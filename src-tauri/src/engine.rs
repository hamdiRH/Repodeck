//! Starts the Go engine as a hidden child process and keeps it alive while the window is open.
//!
//! The engine prints one line when it is ready:
//!   {"event":"ready","port":53211,"token":"<hex>",...}
//! and exits by itself when its input is closed (that is, when this program ends, even by a crash).
//! Only the standard library is used, so this file can be tested alone.

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ready {
    pub port: u16,
    pub token: String,
}

/// Reads port and token from the engine's ready line.
pub fn parse_ready(line: &str) -> Result<Ready, String> {
    let line = line.trim();
    if !line.contains("\"event\":\"ready\"") {
        return Err(format!("not a ready line: {line}"));
    }
    let after_port = line
        .split("\"port\":")
        .nth(1)
        .ok_or("no port in the ready line")?;
    let digits: String = after_port.chars().take_while(|c| c.is_ascii_digit()).collect();
    let port: u16 = digits.parse().map_err(|_| "bad port in the ready line".to_string())?;
    if port == 0 {
        return Err("port is zero".into());
    }
    let after_token = line
        .split("\"token\":\"")
        .nth(1)
        .ok_or("no token in the ready line")?;
    let token: String = after_token.chars().take_while(|c| *c != '"').collect();
    let valid = (16..=128).contains(&token.len()) && token.chars().all(|c| c.is_ascii_hexdigit());
    if !valid {
        return Err("bad token in the ready line".into());
    }
    Ok(Ready { port, token })
}

/// The engine sits next to the app: repodeck-engine(.exe).
pub fn engine_path(app_exe: &Path) -> PathBuf {
    let name = if cfg!(windows) { "repodeck-engine.exe" } else { "repodeck-engine" };
    app_exe.parent().unwrap_or_else(|| Path::new(".")).join(name)
}

/// Portable app: settings live next to the program, in Repodeck-data.
pub fn portable_data_dir(app_exe: &Path) -> PathBuf {
    app_exe.parent().unwrap_or_else(|| Path::new(".")).join("Repodeck-data")
}

/// Small stable hash (FNV-1a, 64 bit) used to name the extracted engine, so a new version never reuses an old file.
pub fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

/// Writes the engine that is built into the Portable program to `dir` and returns its path.
/// The file name carries the hash of its content. An identical file is reused; other versions are removed when possible.
pub fn extract_embedded(bytes: &[u8], dir: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    let ext = if cfg!(windows) { ".exe" } else { "" };
    let name = format!("repodeck-engine-{:016x}{ext}", fnv1a(bytes));
    let target = dir.join(&name);
    let same = std::fs::metadata(&target).map(|m| m.len() == bytes.len() as u64).unwrap_or(false);
    if !same {
        let tmp = dir.join(format!("{name}.part"));
        std::fs::write(&tmp, bytes).map_err(|e| format!("cannot write {}: {e}", tmp.display()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755));
        }
        std::fs::rename(&tmp, &target).map_err(|e| format!("cannot place {}: {e}", target.display()))?;
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let n = entry.file_name().to_string_lossy().to_string();
            if n.starts_with("repodeck-engine-") && n != name {
                let _ = std::fs::remove_file(entry.path()); // an old engine that is still running cannot be removed: ignore
            }
        }
    }
    Ok(target)
}

/// What `Engine::start` says when another copy of Repodeck is already running. The new copy then ends quietly.
pub const ALREADY_RUNNING: &str = "already running";

/// The engine ends with this code when it finds the app already running (see exitAlreadyRunning in engine/nativetray.go).
pub const EXIT_ALREADY_RUNNING: i32 = 3;

/// What the engine is started with: headless, with the tray icon, and told which program Start with Windows must start.
pub fn engine_args(data_dir: Option<&Path>, app_exe: Option<&Path>) -> Vec<std::ffi::OsString> {
    let mut args: Vec<std::ffi::OsString> = vec!["--serve".into(), "--native-tray".into()];
    if let Some(exe) = app_exe {
        args.push("--app-exe".into());
        args.push(exe.into());
    }
    if let Some(dir) = data_dir {
        args.push("--data-dir".into());
        args.push(dir.into());
    }
    args
}

pub struct Engine {
    child: Child,
    _stdin: ChildStdin, // keeping it open is what keeps the engine alive
    ready: Ready,
}

impl Engine {
    pub fn start(path: &Path, timeout: Duration, data_dir: Option<&Path>, app_exe: Option<&Path>) -> Result<Engine, String> {
        let mut cmd = Command::new(path);
        cmd.args(engine_args(data_dir, app_exe));
        cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("cannot start the engine at {}: {e}", path.display()))?;
        let stdin = child.stdin.take().ok_or("no input pipe to the engine")?;
        let stdout = child.stdout.take().ok_or("no output pipe from the engine")?;

        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut lines = BufReader::new(stdout).lines();
            if let Some(Ok(first)) = lines.next() {
                let _ = tx.send(first);
            }
            for _ in lines {} // keep draining so the engine never blocks on a full pipe
        });

        match rx.recv_timeout(timeout) {
            // The engine ended without saying it was ready: because another copy is running, or because it failed.
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                let code = child.wait().ok().and_then(|s| s.code());
                Err(match code {
                    Some(EXIT_ALREADY_RUNNING) => ALREADY_RUNNING.to_string(),
                    _ => "the engine ended before it was ready".to_string(),
                })
            }
            Ok(line) => match parse_ready(&line) {
                Ok(ready) => Ok(Engine { child, _stdin: stdin, ready }),
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    Err(e)
                }
            },
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let _ = child.kill();
                let _ = child.wait();
                Err(format!("the engine did not say it was ready within {} seconds", timeout.as_secs()))
            }
        }
    }

    /// True when the engine ended by itself and cleanly: that is what Quit in the tray does, and then the app ends too.
    /// A crash gives a non-zero code and does not count.
    pub fn quit_by_tray(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(Some(status)) if status.success())
    }

    pub fn ready(&self) -> &Ready {
        &self.ready
    }

    /// What the window needs to call the engine, as JSON. `kind` is "setup" or "portable" (it decides which update file to use).
    pub fn info_json(&self, kind: &str) -> String {
        format!(
            "{{\"baseUrl\":\"http://127.0.0.1:{}\",\"token\":\"{}\",\"kind\":\"{}\"}}",
            self.ready.port, self.ready.token, kind
        )
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Tauri state: the running engine, or why it could not start.
pub struct EngineState(pub Mutex<Result<Engine, String>>);

#[cfg(test)]
mod tests {
    use super::*;

    const LINE: &str = r#"{"buildId":"v0.2.0 · dev","event":"ready","port":53211,"token":"0123456789abcdef0123456789abcdef0123456789abcdef","version":"0.2.0"}"#;

    #[test]
    fn the_engine_is_started_with_the_tray_and_the_program_to_start_with_windows() {
        let a: Vec<String> = engine_args(None, Some(Path::new("C:\\Repodeck\\Repodeck.exe"))).iter().map(|x| x.to_string_lossy().into_owned()).collect();
        assert_eq!(a, ["--serve", "--native-tray", "--app-exe", "C:\\Repodeck\\Repodeck.exe"]);
        let b: Vec<String> = engine_args(Some(Path::new("D:\\data")), None).iter().map(|x| x.to_string_lossy().into_owned()).collect();
        assert_eq!(b, ["--serve", "--native-tray", "--data-dir", "D:\\data"]);
    }

    #[test]
    fn the_exit_code_of_a_second_copy_matches_the_go_engine() {
        assert_eq!(EXIT_ALREADY_RUNNING, 3); // exitAlreadyRunning in engine/nativetray.go
        assert_eq!(ALREADY_RUNNING, "already running");
    }

    // Runs only when REPODECK_ENGINE_BIN points at a real engine (CI sets it). Fakes a second copy: the engine
    // gets a fake program path, so it limits itself; the first one holds the lock, the second ends with code 3.
    #[test]
    #[cfg(windows)]
    fn a_second_copy_ends_with_already_running() {
        let Some(bin) = std::env::var_os("REPODECK_ENGINE_BIN") else { return };
        let app = std::env::current_exe().unwrap();
        let first = Engine::start(Path::new(&bin), Duration::from_secs(10), None, Some(&app)).expect("the first copy starts");
        let second = Engine::start(Path::new(&bin), Duration::from_secs(10), None, Some(&app));
        assert_eq!(second.err().as_deref(), Some(ALREADY_RUNNING));
        drop(first);
    }

    #[test]
    fn parses_a_ready_line() {
        let r = parse_ready(LINE).unwrap();
        assert_eq!(r.port, 53211);
        assert_eq!(r.token.len(), 48);
    }

    #[test]
    fn refuses_bad_lines() {
        for bad in [
            "",
            "hello",
            r#"{"event":"starting","port":1,"token":"0123456789abcdef"}"#,
            r#"{"event":"ready","port":0,"token":"0123456789abcdef"}"#,
            r#"{"event":"ready","port":99999,"token":"0123456789abcdef"}"#,
            r#"{"event":"ready","token":"0123456789abcdef"}"#,
            r#"{"event":"ready","port":5}"#,
            r#"{"event":"ready","port":5,"token":"short"}"#,
            r#"{"event":"ready","port":5,"token":"zzzzzzzzzzzzzzzzzzzz"}"#,
        ] {
            assert!(parse_ready(bad).is_err(), "should refuse: {bad}");
        }
    }

    #[test]
    fn engine_sits_next_to_the_app() {
        let p = engine_path(Path::new("/apps/Repodeck/repodeck.exe"));
        assert_eq!(p.parent().unwrap(), Path::new("/apps/Repodeck"));
        assert!(p.file_name().unwrap().to_string_lossy().starts_with("repodeck-engine"));
    }

    #[test]
    fn a_missing_engine_gives_a_clear_error() {
        let e = Engine::start(Path::new("/nonexistent/repodeck-engine"), Duration::from_secs(1), None, None).err().unwrap();
        assert!(e.contains("cannot start the engine"), "{e}");
    }


    #[test]
    fn portable_data_sits_next_to_the_app() {
        let d = portable_data_dir(Path::new("/tools/Repodeck/Repodeck-Portable.exe"));
        assert_eq!(d, Path::new("/tools/Repodeck/Repodeck-data"));
    }

    #[test]
    fn fnv1a_is_stable_and_sensitive() {
        assert_eq!(fnv1a(b""), 0xcbf2_9ce4_8422_2325);
        assert_eq!(fnv1a(b"a"), 0xaf63_dc4c_8601_ec8c);
        assert_ne!(fnv1a(b"engine v1"), fnv1a(b"engine v2"));
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("repodeck-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn extracts_once_and_reuses_the_file() {
        let dir = temp_dir("reuse");
        let a = extract_embedded(b"engine v1", &dir).unwrap();
        assert_eq!(std::fs::read(&a).unwrap(), b"engine v1");
        let stamp = std::fs::metadata(&a).unwrap().modified().unwrap();
        std::thread::sleep(Duration::from_millis(20));
        let b = extract_embedded(b"engine v1", &dir).unwrap();
        assert_eq!(a, b);
        assert_eq!(std::fs::metadata(&b).unwrap().modified().unwrap(), stamp, "an identical file must not be rewritten");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_new_engine_gets_a_new_file_and_the_old_one_goes() {
        let dir = temp_dir("upgrade");
        let old = extract_embedded(b"engine v1", &dir).unwrap();
        let new = extract_embedded(b"engine v2 longer", &dir).unwrap();
        assert_ne!(old, new);
        assert!(!old.exists(), "old engine should be removed");
        assert_eq!(std::fs::read(&new).unwrap(), b"engine v2 longer");
        let leftovers: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".part")).collect();
        assert!(leftovers.is_empty(), "no half-written files may stay");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unwritable_place_gives_a_clear_error() {
        // A folder cannot be created inside a plain file: this fails on Windows and Linux alike.
        let base = temp_dir("unwritable");
        std::fs::create_dir_all(&base).unwrap();
        let file = base.join("plain-file");
        std::fs::write(&file, b"x").unwrap();
        let e = extract_embedded(b"x", &file.join("engine")).unwrap_err();
        assert!(e.contains("cannot"), "{e}");
        let _ = std::fs::remove_dir_all(&base);
    }

    // Runs only when REPODECK_ENGINE_BIN points at a real engine (CI sets it).
    #[test]
    fn starts_the_real_engine_answers_health_and_stops_it() {
        let Some(bin) = std::env::var_os("REPODECK_ENGINE_BIN") else { return };
        let engine = Engine::start(Path::new(&bin), Duration::from_secs(10), None, None).expect("engine starts");
        let info = engine.info_json("portable");
        assert!(info.contains("\"baseUrl\":\"http://127.0.0.1:"), "{info}");
        assert!(info.contains("\"kind\":\"portable\"}"), "{info}");
        use std::io::{Read, Write};
        let mut s = std::net::TcpStream::connect(("127.0.0.1", engine.ready().port)).unwrap();
        let host = format!("127.0.0.1:{}", engine.ready().port);
        write!(s, "GET /api/v1/health HTTP/1.0\r\nHost: {host}\r\n\r\n").unwrap();
        let mut body = String::new();
        s.read_to_string(&mut body).unwrap();
        assert!(body.starts_with("HTTP/1.0 200") || body.starts_with("HTTP/1.1 200"), "{body}");
        assert!(body.contains("\"ok\":true"), "{body}");
        let port = engine.ready().port;
        drop(engine); // stops the engine
        std::thread::sleep(Duration::from_millis(500));
        assert!(std::net::TcpStream::connect(("127.0.0.1", port)).is_err(), "engine still listening after drop");
    }
}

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

pub struct Engine {
    child: Child,
    _stdin: ChildStdin, // keeping it open is what keeps the engine alive
    ready: Ready,
}

impl Engine {
    pub fn start(path: &Path, timeout: Duration) -> Result<Engine, String> {
        let mut cmd = Command::new(path);
        cmd.arg("--serve")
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
            Ok(line) => match parse_ready(&line) {
                Ok(ready) => Ok(Engine { child, _stdin: stdin, ready }),
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    Err(e)
                }
            },
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                Err(format!("the engine did not say it was ready within {} seconds", timeout.as_secs()))
            }
        }
    }

    pub fn ready(&self) -> &Ready {
        &self.ready
    }

    /// What the window needs to call the engine, as JSON.
    pub fn info_json(&self) -> String {
        format!(
            "{{\"baseUrl\":\"http://127.0.0.1:{}\",\"token\":\"{}\"}}",
            self.ready.port, self.ready.token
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
        let e = Engine::start(Path::new("/nonexistent/repodeck-engine"), Duration::from_secs(1)).err().unwrap();
        assert!(e.contains("cannot start the engine"), "{e}");
    }

    // Runs only when REPODECK_ENGINE_BIN points at a real engine (CI sets it).
    #[test]
    fn starts_the_real_engine_answers_health_and_stops_it() {
        let Some(bin) = std::env::var_os("REPODECK_ENGINE_BIN") else { return };
        let engine = Engine::start(Path::new(&bin), Duration::from_secs(10)).expect("engine starts");
        let info = engine.info_json();
        assert!(info.contains("\"baseUrl\":\"http://127.0.0.1:"), "{info}");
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

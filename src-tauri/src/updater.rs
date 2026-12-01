//! Installing a downloaded update. Std only, so it is tested on its own.
//!
//! The engine has already checked the signature, size and SHA-256 of the file. This module only decides
//! whether a path from the window is the kind of file we expect, and then replaces the program.

use std::path::{Path, PathBuf};

/// Arguments for the Setup installer: silent, reopen the app afterwards, and "this is an update" (same as Tauri's own updater).
pub const SETUP_ARGS: [&str; 3] = ["/S", "/R", "/UPDATE"];

/// The kind of install this build is. The Portable build has the engine built in.
pub const fn install_kind() -> &'static str {
    if cfg!(feature = "embed-engine") {
        "portable"
    } else {
        "setup"
    }
}

/// `Repodeck-<Setup|Portable>-v1.2.3-build45-abcdef1.exe`, checked by hand so no extra crate is needed.
pub fn is_update_file_name(name: &str, kind: &str) -> bool {
    let prefix = match kind {
        "setup" => "Repodeck-Setup-v",
        "portable" => "Repodeck-Portable-v",
        _ => return false,
    };
    let Some(rest) = name.strip_prefix(prefix).and_then(|r| r.strip_suffix(".exe")) else {
        return false;
    };
    let Some((version, tail)) = rest.split_once("-build") else {
        return false;
    };
    let Some((build, sha)) = tail.split_once('-') else {
        return false;
    };
    let version_ok = {
        let parts: Vec<&str> = version.split('.').collect();
        parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
    };
    version_ok
        && !build.is_empty()
        && build.chars().all(|c| c.is_ascii_digit())
        && sha.len() == 7
        && sha.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

/// A path from the window is accepted only when it is a real file, named like our update files for this kind,
/// and sits in a folder called `updates` (where the engine puts verified downloads).
pub fn check_update_file(path: &Path, kind: &str) -> Result<(), String> {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "that is not an update file".to_string())?;
    if !is_update_file_name(name, kind) {
        return Err(format!("{name} is not a {kind} update file"));
    }
    let parent_ok = path.parent().and_then(|p| p.file_name()).map(|n| n == "updates").unwrap_or(false);
    if !parent_ok {
        return Err("the update file is not in the updates folder".to_string());
    }
    if !path.is_file() {
        return Err("the update file is not there any more".to_string());
    }
    Ok(())
}

fn side_name(current: &Path, suffix: &str) -> PathBuf {
    let mut s = current.as_os_str().to_os_string();
    s.push(suffix);
    PathBuf::from(s)
}

/// Portable: put the new program where the running one is. A running .exe can be renamed but not overwritten,
/// so the old one moves aside (`.old`) and the new one takes its name. If anything fails, the old program is put back.
pub fn swap_portable(current: &Path, new_file: &Path) -> Result<(), String> {
    let staged = side_name(current, ".new");
    let old = side_name(current, ".old");
    let _ = std::fs::remove_file(&staged);
    let _ = std::fs::remove_file(&old);
    std::fs::copy(new_file, &staged).map_err(|e| format!("cannot copy the update next to the program: {e}"))?;
    if let Err(e) = std::fs::rename(current, &old) {
        let _ = std::fs::remove_file(&staged);
        return Err(format!("cannot move the running program aside: {e}"));
    }
    if let Err(e) = std::fs::rename(&staged, current) {
        let restored = std::fs::rename(&old, current);
        let _ = std::fs::remove_file(&staged);
        return Err(match restored {
            Ok(()) => format!("cannot put the update in place, the old version was kept: {e}"),
            Err(r) => format!("cannot put the update in place ({e}) and cannot restore the old version ({r}), copy {} back by hand", old.display()),
        });
    }
    Ok(())
}

/// Called when a Portable program starts: removes what a swap left behind.
pub fn cleanup_after_swap(current: &Path) {
    let _ = std::fs::remove_file(side_name(current, ".old"));
    let _ = std::fs::remove_file(side_name(current, ".new"));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("repodeck-upd-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn accepts_our_file_names_only_for_their_kind() {
        assert!(is_update_file_name("Repodeck-Setup-v0.3.0-build60-abcdef1.exe", "setup"));
        assert!(is_update_file_name("Repodeck-Portable-v10.20.30-build7-0123456.exe", "portable"));
        assert!(!is_update_file_name("Repodeck-Setup-v0.3.0-build60-abcdef1.exe", "portable"));
        assert!(!is_update_file_name("Repodeck-Portable-v0.3.0-build60-abcdef1.exe", "setup"));
        assert!(!is_update_file_name("Repodeck-Setup-v0.3.0-build60-abcdef1.exe", "msi"));
    }

    #[test]
    fn refuses_other_names() {
        for bad in [
            "",
            "evil.exe",
            "Repodeck-Setup-v0.3-build60-abcdef1.exe",
            "Repodeck-Setup-v0.3.0-build-abcdef1.exe",
            "Repodeck-Setup-v0.3.0-build60-ABCDEF1.exe",
            "Repodeck-Setup-v0.3.0-build60-abcdef.exe",
            "Repodeck-Setup-v0.3.0-build60-abcdef1.exe.bat",
            "Repodeck-Setup-v0.3.0-build60-abcdef1.msi",
            "Repodeck-Setup-v0.3.x-build60-abcdef1.exe",
            "Repodeck-Setup-v..-build60-abcdef1.exe",
            "..\\Repodeck-Setup-v0.3.0-build60-abcdef1.exe",
        ] {
            assert!(!is_update_file_name(bad, "setup"), "{bad}");
        }
    }

    #[test]
    fn a_file_must_be_in_the_updates_folder_and_exist() {
        let d = dir("check");
        let ups = d.join("updates");
        std::fs::create_dir_all(&ups).unwrap();
        let name = "Repodeck-Setup-v0.3.0-build60-abcdef1.exe";
        assert!(check_update_file(&ups.join(name), "setup").unwrap_err().contains("not there"));
        std::fs::write(ups.join(name), b"x").unwrap();
        assert!(check_update_file(&ups.join(name), "setup").is_ok());
        std::fs::write(d.join(name), b"x").unwrap();
        assert!(check_update_file(&d.join(name), "setup").unwrap_err().contains("updates folder"));
        assert!(check_update_file(&ups.join(name), "portable").is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn swap_puts_the_new_program_in_place_and_keeps_the_old_one_aside() {
        let d = dir("swap");
        let cur = d.join("Repodeck.exe");
        let new = d.join("new.exe");
        std::fs::write(&cur, b"old version").unwrap();
        std::fs::write(&new, b"new version").unwrap();
        swap_portable(&cur, &new).unwrap();
        assert_eq!(std::fs::read(&cur).unwrap(), b"new version");
        assert_eq!(std::fs::read(side_name(&cur, ".old")).unwrap(), b"old version");
        assert!(!side_name(&cur, ".new").exists());
        assert_eq!(std::fs::read(&new).unwrap(), b"new version", "the downloaded file is left as it was");
        cleanup_after_swap(&cur);
        assert!(!side_name(&cur, ".old").exists());
        assert_eq!(std::fs::read(&cur).unwrap(), b"new version");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn swap_with_a_missing_update_changes_nothing() {
        let d = dir("missing");
        let cur = d.join("Repodeck.exe");
        std::fs::write(&cur, b"old version").unwrap();
        let err = swap_portable(&cur, &d.join("nope.exe")).unwrap_err();
        assert!(err.contains("cannot copy"), "{err}");
        assert_eq!(std::fs::read(&cur).unwrap(), b"old version");
        assert!(!side_name(&cur, ".old").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn swap_can_run_again_after_a_leftover() {
        let d = dir("again");
        let cur = d.join("Repodeck.exe");
        let new = d.join("new.exe");
        std::fs::write(&cur, b"v1").unwrap();
        std::fs::write(&new, b"v2").unwrap();
        swap_portable(&cur, &new).unwrap(); // leaves Repodeck.exe.old (v1)
        std::fs::write(&new, b"v3").unwrap();
        swap_portable(&cur, &new).unwrap(); // the old leftover must not block it
        assert_eq!(std::fs::read(&cur).unwrap(), b"v3");
        assert_eq!(std::fs::read(side_name(&cur, ".old")).unwrap(), b"v2");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn setup_args_are_silent_and_mark_an_update() {
        assert_eq!(SETUP_ARGS, ["/S", "/R", "/UPDATE"]);
    }

    #[test]
    fn this_test_build_is_a_setup_build() {
        assert_eq!(install_kind(), "setup"); // the Portable kind is checked in CI with --features embed-engine
    }
}

//! Closing the window and starting hidden. Std only, so it is tested on its own.
//!
//! The tray icon itself belongs to the engine (see engine/nativetray.go). This side only decides what the window does.

use std::sync::atomic::{AtomicBool, Ordering};

/// The window tells us (from Settings) whether closing it should keep Repodeck running in the tray.
/// It is off until the window says otherwise, so a broken tray never leaves an app that cannot be closed.
static KEEP_IN_TRAY: AtomicBool = AtomicBool::new(false);

pub fn set_keep_in_tray(on: bool) {
    KEEP_IN_TRAY.store(on, Ordering::Relaxed);
}

pub fn keep_in_tray() -> bool {
    KEEP_IN_TRAY.load(Ordering::Relaxed)
}

/// Started by Start with Windows (`--tray`): stay in the tray and do not open the window.
pub fn should_start_hidden<I: IntoIterator<Item = String>>(args: I) -> bool {
    args.into_iter().skip(1).any(|a| a == "--tray")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn only_the_tray_argument_hides_the_window() {
        assert!(should_start_hidden(args(&["Repodeck.exe", "--tray"])));
        assert!(!should_start_hidden(args(&["Repodeck.exe"])));
        assert!(!should_start_hidden(args(&["Repodeck.exe", "--traybar"])));
        assert!(!should_start_hidden(args(&["--tray"]))); // the first item is the program name
    }

    #[test]
    fn closing_keeps_the_app_only_after_the_window_asked_for_it() {
        set_keep_in_tray(false);
        assert!(!keep_in_tray());
        set_keep_in_tray(true);
        assert!(keep_in_tray());
        set_keep_in_tray(false);
    }
}

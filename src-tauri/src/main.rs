// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod engine;
mod tray;
mod updater;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

/// Portable build only: the engine program is part of this file (see REPODECK_ENGINE_FILE in the CI build).
#[cfg(feature = "embed-engine")]
static EMBEDDED_ENGINE: &[u8] = include_bytes!(env!("REPODECK_ENGINE_FILE"));

/// The window asks for the engine address and token here (see ui/src/api/engine.ts).
#[tauri::command]
fn engine_info(state: tauri::State<'_, engine::EngineState>) -> Result<String, String> {
    match &*state.0.lock().map_err(|_| "engine state is locked".to_string())? {
        Ok(e) => Ok(e.info_json(updater::install_kind())),
        Err(message) => Err(message.clone()),
    }
}

/// The window says whether closing it should keep Repodeck running in the tray (Settings, and only when the tray icon exists).
#[tauri::command]
fn set_keep_in_tray(on: bool) {
    tray::set_keep_in_tray(on);
}

/// The window asks for this after the engine has downloaded and verified an update (see ui/src/api/update.ts).
/// Setup: starts the new installer silently and closes. Portable: replaces this file with the new one, starts it, and closes.
/// On success this does not return, because the program ends. It returns text only when something went wrong.
#[tauri::command]
fn install_update(path: String) -> Result<(), String> {
    let kind = updater::install_kind();
    let file = PathBuf::from(path);
    updater::check_update_file(&file, kind)?;
    let exe = std::env::current_exe().map_err(|e| format!("cannot find this program: {e}"))?;
    startup_log(&format!("update: installing {} ({kind})", file.display()));
    let mut cmd = if kind == "portable" {
        updater::swap_portable(&exe, &file)?;
        std::process::Command::new(&exe)
    } else {
        let mut c = std::process::Command::new(&file);
        c.args(updater::SETUP_ARGS);
        c
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // not tied to this program and without a console window: it must outlive us
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
    }
    cmd.spawn().map_err(|e| format!("cannot start the update: {e}"))?;
    // The engine stops by itself when this program ends (its input closes).
    std::process::exit(0)
}

/// Writes one line to the file named by REPODECK_STARTUP_LOG, when that variable is set (CI uses it to see what happened).
fn startup_log(line: &str) {
    if let Some(path) = std::env::var_os("REPODECK_STARTUP_LOG") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{line}");
        }
    }
}

const READY_TIMEOUT: Duration = Duration::from_secs(10);

/// Setup and normal build: the engine is installed next to the program.
#[cfg(not(feature = "embed-engine"))]
fn start_engine(exe: &std::path::Path) -> Result<engine::Engine, String> {
    startup_log("mode: installed");
    engine::Engine::start(&engine::engine_path(exe), READY_TIMEOUT, None, Some(exe))
}

/// Portable build: the engine is unpacked into Repodeck-data next to the program, and all settings go there.
/// If that place cannot be written (a read-only folder), the user data folder is used instead.
#[cfg(feature = "embed-engine")]
fn start_engine(exe: &std::path::Path) -> Result<engine::Engine, String> {
    let mut data: PathBuf = engine::portable_data_dir(exe);
    if std::fs::create_dir_all(&data).is_err() {
        let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
        data = base.join("Repodeck").join("portable-data");
        startup_log("data folder next to the program is read-only, using the user folder");
    }
    startup_log(&format!("mode: portable, data folder: {}", data.display()));
    let engine_file = engine::extract_embedded(EMBEDDED_ENGINE, &data.join("engine"))?;
    engine::Engine::start(&engine_file, READY_TIMEOUT, Some(&data), Some(exe))
}

fn main() {
    startup_log("main: started");
    if cfg!(feature = "embed-engine") {
        if let Ok(exe) = std::env::current_exe() {
            updater::cleanup_after_swap(&exe); // what a Portable update left behind
        }
    }
    // The engine is started before the window exists, so it does not depend on the web view being ready.
    let started = std::env::current_exe()
        .map_err(|e| format!("cannot find this program: {e}"))
        .and_then(|exe| start_engine(&exe));
    // A second copy of Repodeck does nothing: the engine already showed the first one, so this one ends quietly.
    if matches!(&started, Err(m) if m == engine::ALREADY_RUNNING) {
        startup_log("already running: this copy ends");
        std::process::exit(0);
    }
    match &started {
        Ok(e) => startup_log(&format!("engine: ready on port {}", e.ready().port)),
        Err(message) => startup_log(&format!("engine: failed: {message}")),
    }

    tauri::Builder::default()
        .manage(engine::EngineState(Mutex::new(started)))
        .invoke_handler(tauri::generate_handler![engine_info, install_update, set_keep_in_tray])
        .on_window_event(|window, event| {
            // Closing the window keeps the app in the tray when Settings says so; Quit in the tray ends everything.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if tray::keep_in_tray() {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            use tauri::Manager;
            // The window starts hidden (tauri.conf.json) so that "start with Windows" shows nothing but the tray icon.
            if let Some(window) = app.get_webview_window("main") {
                if !tray::should_start_hidden(std::env::args()) {
                    let _ = window.show();
                }
            }
            // Quit in the tray ends the engine on purpose; the app ends with it.
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(500));
                let state = handle.state::<engine::EngineState>();
                let quit = match state.0.lock() {
                    Ok(mut guard) => match &mut *guard {
                        Ok(engine) => engine.quit_by_tray(),
                        Err(_) => false,
                    },
                    Err(_) => false,
                };
                if quit {
                    handle.exit(0);
                    return;
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Repodeck");
}

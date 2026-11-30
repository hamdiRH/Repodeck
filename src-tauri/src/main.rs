// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod engine;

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
        Ok(e) => Ok(e.info_json()),
        Err(message) => Err(message.clone()),
    }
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
    engine::Engine::start(&engine::engine_path(exe), READY_TIMEOUT, None)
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
    engine::Engine::start(&engine_file, READY_TIMEOUT, Some(&data))
}

fn main() {
    startup_log("main: started");
    // The engine is started before the window exists, so it does not depend on the web view being ready.
    let started = std::env::current_exe()
        .map_err(|e| format!("cannot find this program: {e}"))
        .and_then(|exe| start_engine(&exe));
    match &started {
        Ok(e) => startup_log(&format!("engine: ready on port {}", e.ready().port)),
        Err(message) => startup_log(&format!("engine: failed: {message}")),
    }

    tauri::Builder::default()
        .manage(engine::EngineState(Mutex::new(started)))
        .invoke_handler(tauri::generate_handler![engine_info])
        .run(tauri::generate_context!())
        .expect("error while running Repodeck");
}

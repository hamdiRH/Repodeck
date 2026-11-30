// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod engine;

use std::sync::Mutex;
use std::time::Duration;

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

fn main() {
    startup_log("main: started");
    // The engine is started before the window exists, so it does not depend on the web view being ready.
    let started = std::env::current_exe()
        .map_err(|e| format!("cannot find this program: {e}"))
        .and_then(|exe| engine::Engine::start(&engine::engine_path(&exe), Duration::from_secs(10)));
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

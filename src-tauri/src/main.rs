// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod engine;

use std::sync::Mutex;
use std::time::Duration;
use tauri::Manager;

/// The window asks for the engine address and token here (see ui/src/api/engine.ts).
#[tauri::command]
fn engine_info(state: tauri::State<'_, engine::EngineState>) -> Result<String, String> {
    match &*state.0.lock().map_err(|_| "engine state is locked".to_string())? {
        Ok(e) => Ok(e.info_json()),
        Err(message) => Err(message.clone()),
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let started = std::env::current_exe()
                .map_err(|e| format!("cannot find this program: {e}"))
                .and_then(|exe| engine::Engine::start(&engine::engine_path(&exe), Duration::from_secs(10)));
            app.manage(engine::EngineState(Mutex::new(started)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine_info])
        .run(tauri::generate_context!())
        .expect("error while running Repodeck");
}

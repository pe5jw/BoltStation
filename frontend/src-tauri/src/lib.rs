//! BoltStation desktop shell.
//!
//! - Start de lokale station-engine als child-process (tenzij er al een draait
//!   of BOLTSTATION_ENGINE_URL gezet is) en stopt hem weer bij afsluiten.
//! - Geeft de frontend het engine-adres via het `engine_info` commando.
//! - Vensterposities en -groottes worden per venster bewaard (window-state).
//!
//! Er wordt nergens een internetverbinding gemaakt: alleen 127.0.0.1.

mod engine;

use std::sync::Mutex;
use tauri::{Manager, RunEvent};

pub struct EngineState(pub Mutex<engine::Engine>);

#[tauri::command]
fn engine_info(state: tauri::State<EngineState>) -> engine::EngineInfo {
    state.0.lock().unwrap().info()
}

#[tauri::command]
fn engine_restart(state: tauri::State<EngineState>) -> Result<engine::EngineInfo, String> {
    let mut e = state.0.lock().unwrap();
    e.stop();
    e.start()?;
    Ok(e.info())
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            let mut eng = engine::Engine::from_environment();
            if let Err(err) = eng.start() {
                eprintln!("BoltStation: engine niet gestart: {err}");
            }
            app.manage(EngineState(Mutex::new(eng)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine_info, engine_restart])
        .build(tauri::generate_context!())
        .expect("BoltStation kon niet starten");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<EngineState>() {
                state.0.lock().unwrap().stop();
            }
        }
    });
}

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

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Ready {
    ready: bool,
    /// adres waar de engine de interface zelf serveert (zelfde origin = geen CORS)
    ui_url: Option<String>,
}

/// Wacht (max. `timeout_ms`) tot de engine antwoordt. Draait buiten de UI-thread.
#[tauri::command]
async fn engine_ready(state: tauri::State<'_, EngineState>, timeout_ms: u64) -> Result<Ready, String> {
    let (port, webroot, base) = {
        let mut e = state.0.lock().unwrap();
        (e.port(), e.has_webroot(), e.info().base_url)
    };
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms);
    loop {
        if engine::http_status(port, "/api/state") == Some(200) {
            let webroot = webroot && state.0.lock().unwrap().has_webroot();
            let ui = webroot && engine::http_status(port, "/index.html") == Some(200);
            return Ok(Ready { ready: true, ui_url: ui.then(|| format!("{base}/index.html")) });
        }
        // Engine al gestopt (bijv. ongeldig argument): niet blijven wachten.
        let stopped = {
            let mut e = state.0.lock().unwrap();
            let i = e.info();
            i.managed && !i.running && !e.retry_without_webroot_if_unsupported()
        };
        if stopped || std::time::Instant::now() >= deadline {
            return Ok(Ready { ready: false, ui_url: None });
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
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
        .invoke_handler(tauri::generate_handler![engine_info, engine_restart, engine_ready])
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

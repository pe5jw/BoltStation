//! BoltStation desktop shell.
//!
//! - Start de lokale station-engine als child-process (tenzij er al een draait
//!   of BOLTSTATION_ENGINE_URL gezet is) en stopt hem weer bij afsluiten.
//! - Geeft de frontend het engine-adres via het `engine_info` commando.
//! - Vensterposities en -groottes worden per venster bewaard (window-state).
//!
//! Er wordt nergens een internetverbinding gemaakt: alleen 127.0.0.1.

#[macro_use]
mod i18n;
mod audio_bridge;
mod dvk;
mod engine;
mod firewall;
mod logbook;
mod cwkey;
mod midi;
mod windows;
mod winkey;
mod ntp;
mod wintime;
mod wsjtx_run;
mod wsjtx;
mod web;
mod tray;
mod tts;
mod watchdog;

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
    /// verandert bij elke installatie; in het adres zodat de webview geen oude
    /// index.html uit zijn cache gebruikt
    ui_version: String,
}

/// Wacht (max. `timeout_ms`) tot de engine antwoordt. Draait buiten de UI-thread.
#[tauri::command]
async fn engine_ready(state: tauri::State<'_, EngineState>, timeout_ms: u64) -> Result<Ready, String> {
    let webroot = state.0.lock().unwrap().has_webroot();
    let ui_version = state.0.lock().unwrap().ui_version();
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(timeout_ms);
    loop {
        // Poort per ronde opnieuw lezen: die kan wisselen als de engine uitwijkt.
        let (port, base) = {
            let mut e = state.0.lock().unwrap();
            (e.port(), e.info().base_url)
        };
        if engine::http_status(port, "/api/state") == Some(200) {
            let webroot = webroot && state.0.lock().unwrap().has_webroot();
            let ui = webroot && engine::http_status(port, "/index.html") == Some(200);
            return Ok(Ready { ready: true, ui_url: ui.then(|| format!("{base}/index.html")), ui_version });
        }
        // Engine al gestopt (bijv. ongeldig argument): niet blijven wachten.
        let stopped = {
            let mut e = state.0.lock().unwrap();
            let i = e.info();
            i.managed
                && !i.running
                && !e.retry_without_webroot_if_unsupported()
                && !e.retry_on_other_port_if_bind_failed()
        };
        if stopped || std::time::Instant::now() >= deadline {
            return Ok(Ready { ready: false, ui_url: None, ui_version });
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
}

/// Paneelvenster openen; positie/grootte en webview-opslag in de data-map.
/// Moet async zijn: een venster maken vanuit een synchroon commando loopt op
/// Windows vast (WebView2 wacht op de UI-thread die het commando uitvoert).
#[tauri::command]
async fn open_panel(
    app: tauri::AppHandle,
    label: String,
    url: String,
    title: String,
    width: f64,
    height: f64,
) -> Result<(), String> {
    windows::open(&app, &label, &url, &title, width, height)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Zelftest (alleen met BOLTSTATION_SELFTEST=1, voor CI): schrijft de open
/// vensters naar <data>/selftest.txt en sluit de app.
#[tauri::command]
async fn selftest_done(app: tauri::AppHandle, note: String) -> Result<(), String> {
    if std::env::var("BOLTSTATION_SELFTEST").map(|v| v.is_empty()).unwrap_or(true) {
        return Err(tr!("zelftest staat uit", "self-test is off", "Selbsttest ist aus"));
    }
    let mut labels: Vec<String> = app.webview_windows().keys().cloned().collect();
    labels.sort();
    let _ = std::fs::write(
        engine::data_dir().join("selftest.txt"),
        format!("windows={}\nnote={note}\n", labels.join(",")),
    );
    app.exit(0);
    Ok(())
}

// ── MIDI ────────────────────────────────────────────────────────────────
#[tauri::command]
async fn midi_devices() -> Vec<String> {
    midi::Midi::devices()
}

#[tauri::command]
fn midi_config(m: tauri::State<'_, midi::Midi>) -> midi::MidiConfig {
    m.config()
}

#[tauri::command]
async fn midi_set_config(m: tauri::State<'_, midi::Midi>, config: midi::MidiConfig) -> Result<midi::MidiStatus, String> {
    Ok(m.set_config(config))
}

#[tauri::command]
fn midi_status(m: tauri::State<'_, midi::Midi>) -> midi::MidiStatus {
    m.status()
}

#[tauri::command]
fn midi_learn(m: tauri::State<'_, midi::Midi>, action: String, turn: bool) {
    m.learn(action, turn)
}

#[tauri::command]
fn midi_cancel_learn(m: tauri::State<'_, midi::Midi>) {
    m.cancel_learn()
}

#[tauri::command]
fn engine_restart(state: tauri::State<EngineState>) -> Result<engine::EngineInfo, String> {
    let mut e = state.0.lock().unwrap();
    e.stop();
    e.start()?;
    Ok(e.info())
}

/// Zet per-gebruiker-mappen van dit proces om naar <data>/app/…
/// (Linux: XDG; Windows: WebView2-gebruikersmap als extra vangnet).
pub fn redirect_user_dirs() {
    let base = engine::data_dir().join("app");
    for (var, sub) in [("XDG_DATA_HOME", "share"), ("XDG_CONFIG_HOME", "config"), ("XDG_CACHE_HOME", "cache")] {
        let d = base.join(sub);
        let _ = std::fs::create_dir_all(&d);
        if cfg!(target_os = "linux") {
            std::env::set_var(var, &d);
        }
    }
    if cfg!(windows) {
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", windows::webview_data_dir());
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        .manage(windows::WindowStore::load())
        .on_window_event(windows::on_event)
        .setup(|app| {
            let mut eng = engine::Engine::from_environment();
            if let Err(err) = eng.start() {
                eprintln!("BoltStation: engine niet gestart: {err}");
            }
            app.manage(EngineState(Mutex::new(eng)));
            watchdog::start(app.handle().clone());
            app.manage(cwkey::CwKey::start(app.handle().clone()));
            app.manage(midi::Midi::start(app.handle().clone()));
            wsjtx::apply(app.handle());
            audio_bridge::apply(app.handle());
            winkey::apply(app.handle());
            // Hoofdvenster zelf maken (niet via tauri.conf.json), zodat ook dat zijn
            // webview-opslag in de data-map heeft.
            let selftest = std::env::var("BOLTSTATION_SELFTEST").ok().filter(|v| !v.is_empty());
            tray::setup(app.handle())?;
            if selftest.is_none() && tray::start_hidden() {
                // alleen het tray-icoon: engine en webtoegang draaien, geen vensters
                tray::mark_in_tray();
            } else {
                let start = match selftest {
                    Some(v) => format!("{}&selftest={v}", tray::TRX_START),
                    None => tray::TRX_START.to_string(),
                };
                windows::open(app.handle(), "trx", &start, "BoltStation — TRX", 1280.0, 800.0)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            engine_info, engine_restart, engine_ready, open_panel, selftest_done,
            midi_devices, midi_config, midi_set_config, midi_status, midi_learn, midi_cancel_learn,
            logbook::log_list, logbook::log_load, logbook::log_save_meta, logbook::log_put_qso,
            logbook::log_delete_qso, logbook::log_delete, logbook::log_export,
            logbook::log_settings, logbook::log_set_settings, logbook::n1mm_send,
            dvk::dvk_list, dvk::dvk_operator, dvk::dvk_set_operator, dvk::dvk_save, dvk::dvk_load, dvk::dvk_delete, dvk::dvk_labels, dvk::dvk_set_labels,
            dvk::dvk_rec_start, dvk::dvk_rec_status, dvk::dvk_rec_stop, dvk::recording_save, dvk::recordings_open_dir, dvk::dvk_letter_save, dvk::dvk_letters_status, dvk::sstv_save, dvk::sstv_open_dir,
            wsjtx::wsjtx_status, wsjtx::wsjtx_apply, wsjtx::wsjtx_decodes, wsjtx::wsjtx_reply, wsjtx::wsjtx_halt, wsjtx_run::wsjtx_run_status, wsjtx_run::wsjtx_run_config, wsjtx_run::wsjtx_start, wsjtx_run::wsjtx_stop, ntp::ntp_query, wintime::clock_status, wintime::clock_setup, wintime::clock_resync, winkey::winkey_get, winkey::winkey_set, winkey::winkey_status, cwkey::cwkey_config, cwkey::cwkey_status,
            audio_bridge::bridge_devices, audio_bridge::bridge_get, audio_bridge::bridge_set, audio_bridge::bridge_status,
            firewall::firewall_suite_status, firewall::firewall_suite_open, web::web_config, web::web_config_set, web::web_certs_open, web::web_ca_install, tray::app_config, tray::app_config_set, tray::close_choice, tray::open_url, i18n::set_ui_lang,
            tts::tts_status, tts::tts_install_piper, tts::tts_install_voice, tts::tts_remove_voice, tts::tts_synth, tts::tts_settings, tts::tts_set_settings, tts::tts_open_dir
        ])
        .build(tauri::generate_context!())
        .expect("BoltStation kon niet starten");

    app.run(|handle, event| {
        // laatste venster dicht (bv. een paneel terwijl TRX in de tray staat): blijven draaien;
        // alleen "Afsluiten" (met exitcode) stopt BoltStation
        if let RunEvent::ExitRequested { code: None, api, .. } = &event {
            api.prevent_exit();
            return;
        }
        if let RunEvent::Exit = event {
            handle.state::<windows::WindowStore>().save();
            // eerst MIDI (MOX uit als er via MIDI gezonden kon worden), dan de engine stoppen
            if let Some(m) = handle.try_state::<midi::Midi>() {
                m.shutdown();
            }
            audio_bridge::shutdown();
            // WSJT-X dat BoltStation startte netjes afsluiten (bewaart zijn instellingen)
            wsjtx_run::stop();
            if let Some(state) = handle.try_state::<EngineState>() {
                state.0.lock().unwrap().stop();
            }
        }
    });
}

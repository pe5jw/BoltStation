//! Tray-icoon en achtergrondstand.
//!
//! - Tray-icoon altijd aanwezig: BoltStation openen, open in browser (webtoegang),
//!   engine herstarten, afsluiten. Klikken op het icoon = openen.
//! - TRX-venster sluiten (X): vragen "naar de tray of afsluiten?", of vast een van beide.
//!   In de tray lopen engine en webtoegang door.
//! - Verborgen starten (instelling of `--headless`): alleen het tray-icoon.
//! - In de tray-stand kan de geluidskaart van deze pc gedempt worden (engine-patch 11);
//!   de audio naar de browser loopt gewoon door.
//!
//! Instellingen in <data>/app.json.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};

use crate::engine::data_dir;
use crate::EngineState;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct AppConfig {
    /// TRX-venster sluiten (X): "ask" = vragen, "tray" = naar de tray, "quit" = afsluiten
    pub close_action: String,
    /// oude instelling (vóór close_action); alleen nog gelezen
    #[serde(skip_serializing)]
    pub close_to_tray: Option<bool>,
    /// starten met alleen het tray-icoon
    pub start_hidden: bool,
    /// geluidskaart van deze pc stil zolang er geen venster open is
    pub mute_host_in_tray: bool,
}

impl Default for AppConfig {
    fn default() -> Self {
        AppConfig { close_action: String::new(), close_to_tray: None, start_hidden: false, mute_host_in_tray: true }
    }
}

fn path() -> std::path::PathBuf {
    data_dir().join("app.json")
}

pub fn load() -> AppConfig {
    let mut c: AppConfig = std::fs::read_to_string(path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if !matches!(c.close_action.as_str(), "ask" | "tray" | "quit") {
        // oude instelling "sluiten = afsluiten" overnemen, verder: vragen
        c.close_action = if c.close_to_tray == Some(false) { "quit" } else { "ask" }.into();
    }
    c
}

/// Staat de vraag "tray of afsluiten" open?
static ASKING: AtomicBool = AtomicBool::new(false);

/// Klik op X van het TRX-venster. Geeft true als het venster open moet blijven.
pub fn on_close<R: Runtime>(app: &AppHandle<R>) -> bool {
    use tauri::Emitter;
    if !available() {
        app.exit(0);
        return false;
    }
    match load().close_action.as_str() {
        "tray" => {
            hide_all(app);
            true
        }
        "quit" => {
            app.exit(0);
            false
        }
        _ => {
            // nogmaals X terwijl de vraag openstaat (of de interface reageert niet): afsluiten
            if ASKING.swap(true, Ordering::SeqCst) || app.emit_to("trx", "close-ask", ()).is_err() {
                app.exit(0);
                return false;
            }
            true
        }
    }
}

/// Antwoord op de vraag: "tray", "quit" of "cancel"; met remember wordt het de vaste keuze.
#[tauri::command]
pub fn close_choice(app: AppHandle, action: String, remember: bool) -> Result<(), String> {
    ASKING.store(false, Ordering::SeqCst);
    if remember && (action == "tray" || action == "quit") {
        let mut c = load();
        c.close_action = action.clone();
        save(&c)?;
    }
    match action.as_str() {
        "tray" => hide_all(&app),
        "quit" => app.exit(0),
        _ => {}
    }
    Ok(())
}

fn save(c: &AppConfig) -> Result<(), String> {
    let s = serde_json::to_string_pretty(c).map_err(|e| e.to_string())?;
    std::fs::write(path(), s).map_err(|e| e.to_string())
}

/// Staat BoltStation nu in de tray (geen zichtbaar TRX-venster)?
static IN_TRAY: AtomicBool = AtomicBool::new(false);
/// Vensters die verborgen zijn bij "naar de tray", om ze weer te tonen.
static HIDDEN: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Start BoltStation verborgen? (`--headless` of instelling)
pub fn start_hidden() -> bool {
    available() && (std::env::args().any(|a| a == "--headless" || a == "--tray") || load().start_hidden)
}

pub const TRX_START: &str = "index.html?panel=trx";

/// Is er een tray? Op Linux alleen als de appindicator-bibliotheek aanwezig is
/// (anders zou het tray-icoon BoltStation laten crashen).
static AVAILABLE: AtomicBool = AtomicBool::new(false);

pub fn available() -> bool {
    AVAILABLE.load(Ordering::SeqCst)
}

#[cfg(target_os = "linux")]
fn tray_library_present() -> bool {
    ["libayatana-appindicator3.so.1", "libappindicator3.so.1", "libayatana-appindicator3.so", "libappindicator3.so"]
        .iter()
        .any(|name| {
            let c = std::ffi::CString::new(*name).unwrap();
            let h = unsafe { libc::dlopen(c.as_ptr(), libc::RTLD_LAZY) };
            if h.is_null() {
                false
            } else {
                unsafe { libc::dlclose(h) };
                true
            }
        })
}

#[cfg(not(target_os = "linux"))]
fn tray_library_present() -> bool {
    true
}

/// Laat de desktop tray-iconen zien? Op Linux tekent het paneel ze alleen als er een
/// StatusNotifier-host is (KDE, GNOME met extensie, wf-panel met tray-plugin …). Zonder
/// host valt appindicator onder X11 terug op een XEmbed-tray, onder Wayland is er dan
/// niets: het icoon is onzichtbaar en "naar de tray" zou BoltStation onbereikbaar maken.
#[cfg(target_os = "linux")]
fn tray_host_present() -> bool {
    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    if !wayland {
        return true;
    }
    let out = std::process::Command::new("dbus-send")
        .args([
            "--session",
            "--print-reply=literal",
            "--reply-timeout=1000",
            "--dest=org.freedesktop.DBus",
            "/org/freedesktop/DBus",
            "org.freedesktop.DBus.NameHasOwner",
            "string:org.kde.StatusNotifierWatcher",
        ])
        .output();
    match out {
        // dbus-send werkt: alleen een tray als de watcher er is
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).contains("true"),
        // dbus-send ontbreekt of faalt: niet raden, de tray gewoon proberen
        _ => true,
    }
}

#[cfg(not(target_os = "linux"))]
fn tray_host_present() -> bool {
    true
}

pub fn setup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if !tray_library_present() {
        eprintln!("BoltStation: geen tray (installeer libayatana-appindicator3-1)");
        return Ok(());
    }
    if !tray_host_present() {
        eprintln!("BoltStation: het paneel van deze desktop toont geen tray-iconen (geen StatusNotifierWatcher); venster sluiten = afsluiten");
        return Ok(());
    }
    AVAILABLE.store(true, Ordering::SeqCst);
    let open = MenuItem::with_id(app, "open", tr!("BoltStation openen", "Open BoltStation", "BoltStation öffnen"), true, None::<&str>)?;
    let browser = MenuItem::with_id(app, "browser", tr!("Open in browser (webtoegang)", "Open in browser (web access)", "Im Browser öffnen (Webzugang)"), true, None::<&str>)?;
    let restart = MenuItem::with_id(app, "restart", tr!("Engine herstarten", "Restart engine", "Engine neu starten"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Afsluiten", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &browser, &restart, &sep, &quit])?;
    let mut b = TrayIconBuilder::with_id("main")
        .tooltip("BoltStation")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show(app),
            "browser" => open_browser(),
            "restart" => {
                if let Some(s) = app.try_state::<EngineState>() {
                    let mut e = s.0.lock().unwrap();
                    e.stop();
                    let _ = e.start();
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    host_audio_keeper(app.clone());
    Ok(())
}

/// Vensters tonen (of het TRX-venster maken als BoltStation verborgen startte).
pub fn show<R: Runtime>(app: &AppHandle<R>) {
    IN_TRAY.store(false, Ordering::SeqCst);
    let hidden: Vec<String> = std::mem::take(&mut *HIDDEN.lock().unwrap());
    for label in hidden {
        if let Some(w) = app.get_webview_window(&label) {
            let _ = w.show();
        }
    }
    let _ = crate::windows::open(app, "trx", TRX_START, "BoltStation — TRX", 1280.0, 800.0);
}

/// Alle vensters verbergen; BoltStation loopt door in de tray.
pub fn hide_all<R: Runtime>(app: &AppHandle<R>) {
    let mut hidden = HIDDEN.lock().unwrap();
    for (label, w) in app.webview_windows() {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            if !hidden.contains(&label) {
                hidden.push(label);
            }
        }
    }
    IN_TRAY.store(true, Ordering::SeqCst);
}

/// Begint BoltStation in de tray?
pub fn mark_in_tray() {
    IN_TRAY.store(true, Ordering::SeqCst);
}

fn open_browser() {
    let c = crate::web::load();
    if !c.enabled {
        return;
    }
    let url = format!("https://127.0.0.1:{}/", c.https_port);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("cmd").args(["/C", "start", "", &url]).creation_flags(0x0800_0000).spawn();
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("xdg-open").arg(&url).spawn();
    }
}

/// Houdt de demping van de geluidskaart in lijn met de tray-stand, ook na een
/// herstart van de engine (die begint weer ongedempt).
fn host_audio_keeper<R: Runtime>(app: AppHandle<R>) {
    std::thread::Builder::new()
        .name("host-audio".into())
        .spawn(move || {
            let mut last: Option<bool> = None;
            let mut last_sent = Instant::now() - Duration::from_secs(60);
            loop {
                std::thread::sleep(Duration::from_secs(1));
                let want = IN_TRAY.load(Ordering::SeqCst) && load().mute_host_in_tray;
                // bij verandering meteen, anders elke 10 s (engine kan herstart zijn)
                if last == Some(want) && last_sent.elapsed() < Duration::from_secs(10) {
                    continue;
                }
                let Some(state) = app.try_state::<EngineState>() else { continue };
                let port = state.0.lock().unwrap().port();
                let body = format!(r#"{{"muted":{want}}}"#);
                if crate::engine::http_post_json(port, "/api/boltstation/host-audio", &body).is_some() {
                    last = Some(want);
                    last_sent = Instant::now();
                }
            }
        })
        .ok();
}

#[tauri::command]
pub fn app_config() -> serde_json::Value {
    let mut v = serde_json::to_value(load()).unwrap_or_default();
    v["trayAvailable"] = serde_json::Value::Bool(available());
    v
}

#[tauri::command]
pub fn app_config_set(config: AppConfig) -> Result<serde_json::Value, String> {
    save(&config)?;
    Ok(app_config())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults() {
        let c = AppConfig::default();
        assert!(!c.start_hidden && c.mute_host_in_tray);
        let p: AppConfig = serde_json::from_str(r#"{"startHidden":true,"closeToTray":false}"#).unwrap();
        assert!(p.start_hidden && p.close_to_tray == Some(false));
        let s = serde_json::to_string(&AppConfig { close_action: "tray".into(), ..AppConfig::default() }).unwrap();
        assert!(s.contains(r#""closeAction":"tray""#) && !s.contains("closeToTray"));
    }
}

/// Een vaste webpagina openen in de standaardbrowser (Over-pagina: Ko-fi, GitHub).
/// Alleen https-adressen van een paar bekende sites; niets anders wordt geopend.
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    const ALLOWED: [&str; 2] = ["https://ko-fi.com/", "https://github.com/"];
    if !ALLOWED.iter().any(|p| url.starts_with(p)) || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return Err("adres niet toegestaan".into());
    }
    #[cfg(windows)]
    let r = {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).creation_flags(0x0800_0000).spawn()
    };
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

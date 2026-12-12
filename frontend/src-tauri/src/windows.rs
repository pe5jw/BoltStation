//! Vensters zelf beheren, zodat er niets in het gebruikersprofiel komt:
//! - webview-opslag (o.a. localStorage) in <data>/webview
//! - positie en grootte per venster in <data>/windows.json
//!
//! Elk paneel is een los, vrij te plaatsen venster; bij heropenen komt het
//! terug waar het stond, mits die plek nog op een aangesloten scherm ligt.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

use crate::engine::data_dir;

#[derive(Serialize, Deserialize, Clone, Copy, Default)]
pub struct Geometry {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

#[derive(Default)]
pub struct WindowStore(pub Mutex<HashMap<String, Geometry>>);

fn store_path() -> PathBuf {
    data_dir().join("windows.json")
}

pub fn webview_data_dir() -> PathBuf {
    let d = data_dir().join("webview");
    let _ = std::fs::create_dir_all(&d);
    d
}

impl WindowStore {
    pub fn load() -> Self {
        let map = std::fs::read_to_string(store_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        WindowStore(Mutex::new(map))
    }

    pub fn save(&self) {
        let map = self.0.lock().unwrap();
        if let Ok(json) = serde_json::to_vec_pretty(&*map) {
            let _ = std::fs::write(store_path(), json);
        }
    }
}

/// Huidige positie/grootte van een venster vastleggen (niet als het geminimaliseerd is).
pub fn remember<R: Runtime>(window: &Window<R>) {
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let store = window.state::<WindowStore>();
    let mut map = store.0.lock().unwrap();
    let entry = map.entry(window.label().to_string()).or_default();
    entry.maximized = maximized;
    if !maximized {
        if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
            entry.x = pos.x;
            entry.y = pos.y;
            entry.width = size.width;
            entry.height = size.height;
        }
    }
}

pub fn on_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            remember(window);
            // Tussendoor opslaan (max. 2x per seconde), zodat ook een crash of
            // geforceerd afsluiten de laatste indeling niet kwijtraakt.
            static LAST: Mutex<Option<std::time::Instant>> = Mutex::new(None);
            let mut last = LAST.lock().unwrap();
            if last.map_or(true, |t| t.elapsed() >= std::time::Duration::from_millis(500)) {
                *last = Some(std::time::Instant::now());
                window.state::<WindowStore>().save();
            }
        }
        WindowEvent::CloseRequested { api, .. } => {
            remember(window);
            window.state::<WindowStore>().save();
            // Hoofdvenster (TRX) dicht: naar de tray (engine en webtoegang lopen door),
            // of de hele BoltStation dicht (zie RunEvent::Exit in lib.rs).
            if window.label() == "trx" {
                if crate::tray::available() && crate::tray::load().close_to_tray {
                    api.prevent_close();
                    crate::tray::hide_all(window.app_handle());
                } else {
                    window.app_handle().exit(0);
                }
            }
        }
        WindowEvent::Destroyed => {
            remember(window);
            window.state::<WindowStore>().save();
        }
        _ => {}
    }
}

fn on_some_monitor<R: Runtime>(app: &AppHandle<R>, g: &Geometry) -> bool {
    let (cx, cy) = (g.x + 40, g.y + 20); // titelbalk moet zichtbaar zijn
    app.available_monitors()
        .map(|ms| {
            ms.iter().any(|m| {
                let (p, s) = (m.position(), m.size());
                cx >= p.x && cy >= p.y && cx < p.x + s.width as i32 && cy < p.y + s.height as i32
            })
        })
        .unwrap_or(false)
}

/// Open (of toon) een venster. `url` is óf een pad in de app ("index.html?panel=dsp"),
/// óf een volledig http-adres (interface geserveerd door de engine).
pub fn open<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    url: &str,
    title: &str,
    width: f64,
    height: f64,
) -> tauri::Result<WebviewWindow<R>> {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(w);
    }
    let webview_url = if url.starts_with("http://") || url.starts_with("https://") {
        WebviewUrl::External(url.parse().map_err(|_| tauri::Error::InvalidWebviewUrl("ongeldige url"))?)
    } else {
        WebviewUrl::App(url.into())
    };
    let saved = app.state::<WindowStore>().0.lock().unwrap().get(label).copied();
    let window = WebviewWindowBuilder::new(app, label, webview_url)
        .title(title)
        .inner_size(width, height)
        .min_inner_size(320.0, 200.0)
        .resizable(true)
        .data_directory(webview_data_dir())
        .visible(false);
    // Windows (WebView2): vensters op de achtergrond niet afremmen. Anders lopen
    // timers in een verborgen of bedekt venster minutenlang achter, en mist
    // bv. WSPR zijn zendmoment of hapert RTTY/DVK-audio. Alle vensters krijgen
    // dezelfde argumenten (verplicht bij één gedeelde data-map). De eerste drie
    // zijn wat wry standaard meegeeft.
    #[cfg(windows)]
    let window = window.additional_browser_args(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling \
         --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows",
    );
    let window = window.build()?;
    if let Some(g) = saved {
        if g.width >= 100 && g.height >= 80 {
            let _ = window.set_size(PhysicalSize::new(g.width, g.height));
        }
        if on_some_monitor(app, &g) {
            let _ = window.set_position(PhysicalPosition::new(g.x, g.y));
        }
        if g.maximized {
            let _ = window.maximize();
        }
    }
    window.show()?;
    Ok(window)
}

//! Webtoegang: de engine opent een HTTPS-poort op het LAN en serveert daar dezelfde
//! interface, zodat je vanaf een tablet of laptop kunt luisteren en bedienen.
//! Instelling in <data>/web.json. Optioneel een toegangscode (geen account).

use serde::{Deserialize, Serialize};
use std::net::UdpSocket;
use std::path::PathBuf;

use crate::engine::data_dir;
use crate::EngineState;

pub const DEFAULT_HTTPS_PORT: u16 = 5809;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct WebConfig {
    pub enabled: bool,
    pub https_port: u16,
    /// leeg = geen toegangscode
    pub code: String,
    /// extra namen in het certificaat (bv. "shack.tail1234.ts.net")
    pub extra_names: Vec<String>,
}

impl Default for WebConfig {
    fn default() -> Self {
        WebConfig { enabled: false, https_port: DEFAULT_HTTPS_PORT, code: String::new(), extra_names: Vec::new() }
    }
}

fn path() -> PathBuf {
    data_dir().join("web.json")
}

pub fn load() -> WebConfig {
    std::fs::read_to_string(path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save(c: &WebConfig) -> Result<(), String> {
    let s = serde_json::to_string_pretty(c).map_err(|e| e.to_string())?;
    std::fs::write(path(), s).map_err(|e| e.to_string())
}

/// Lokaal adres waarlangs `target` bereikt wordt. Er gaat geen pakket de deur uit:
/// connect() op UDP kiest alleen de route.
fn local_ip_towards(target: &str) -> Option<String> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect(target).ok()?;
    let ip = s.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then(|| ip.to_string())
}

/// Adressen waarop de interface te bereiken is (LAN en, als aanwezig, Tailscale).
pub fn urls(port: u16) -> Vec<String> {
    let mut ips: Vec<String> = Vec::new();
    for t in ["192.168.0.1:9", "10.0.0.1:9", "172.16.0.1:9", "100.100.100.100:9"] {
        if let Some(ip) = local_ip_towards(t) {
            if !ips.contains(&ip) {
                ips.push(ip);
            }
        }
    }
    let mut out: Vec<String> = ips.into_iter().map(|ip| format!("https://{ip}:{port}/")).collect();
    if let Ok(h) = std::env::var(if cfg!(windows) { "COMPUTERNAME" } else { "HOSTNAME" }) {
        if !h.is_empty() {
            out.push(format!("https://{}:{port}/", h.to_lowercase()));
        }
    }
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebStatus {
    config: WebConfig,
    urls: Vec<String>,
}

#[tauri::command]
pub fn web_config() -> WebStatus {
    let config = load();
    let urls = if config.enabled { urls(config.https_port) } else { vec![] };
    WebStatus { config, urls }
}

/// Opslaan en de engine opnieuw starten (de HTTPS-poort is een startoptie).
#[tauri::command]
pub async fn web_config_set(state: tauri::State<'_, EngineState>, config: WebConfig) -> Result<WebStatus, String> {
    let mut c = config;
    if c.https_port < 1024 {
        c.https_port = DEFAULT_HTTPS_PORT;
    }
    c.code = c.code.trim().to_string();
    c.extra_names = c
        .extra_names
        .iter()
        .flat_map(|n| n.split([',', ';', ' ']))
        .map(|n| n.trim().to_lowercase())
        .filter(|n| !n.is_empty() && n.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '.' || ch == '-'))
        .collect();
    c.extra_names.dedup();
    let old = load();
    save(&c)?;
    if old.enabled != c.enabled || old.https_port != c.https_port || old.code != c.code || old.extra_names != c.extra_names {
        let mut e = state.0.lock().unwrap();
        e.stop();
        e.start()?;
    }
    Ok(web_config())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_is_off() {
        let c = WebConfig::default();
        assert!(!c.enabled);
        assert_eq!(c.https_port, DEFAULT_HTTPS_PORT);
    }

    #[test]
    fn parses_partial_json() {
        let c: WebConfig = serde_json::from_str(r#"{"enabled":true}"#).unwrap();
        assert!(c.enabled);
        assert!(c.extra_names.is_empty());
        assert_eq!(c.https_port, DEFAULT_HTTPS_PORT);
        assert!(c.code.is_empty());
    }

    #[test]
    fn urls_have_port() {
        for u in urls(5809) {
            assert!(u.starts_with("https://") && u.ends_with(":5809/"));
        }
    }
}

/// Map met certificaten (<data>/certs): eigen web.crt/web.key en de openbare CA.
fn certs_dir() -> PathBuf {
    let d = data_dir().join("certs");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// De certificatenmap openen in de bestandsverkenner.
#[tauri::command]
pub fn web_certs_open() -> Result<(), String> {
    let d = certs_dir();
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(&d).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(&d).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// BoltStation-CA vertrouwen op deze pc. Windows: in "Vertrouwde basiscertificerings-
/// instanties" van de huidige gebruiker (Windows vraagt zelf om bevestiging; geen
/// beheerder nodig). Linux: kan niet zonder sudo; geeft het commando terug.
#[tauri::command]
pub async fn web_ca_install() -> Result<String, String> {
    let ca = certs_dir().join("boltstation-ca.crt");
    if !ca.exists() {
        return Err(tr!("Er is nog geen BoltStation-CA. Zet de webtoegang aan; de engine maakt hem bij het starten.", "There is no BoltStation CA yet. Turn on web access; the engine creates it when it starts.", "Es gibt noch keine BoltStation-CA. Webzugang einschalten; die Engine erstellt sie beim Start."));
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let out = std::process::Command::new("certutil")
            .args(["-user", "-addstore", "Root"])
            .arg(&ca)
            .creation_flags(0x0800_0000)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(tr!("Geïnstalleerd. Herstart de browser als die al open stond.", "Installed. Restart the browser if it was already open.", "Installiert. Browser neu starten, falls er schon offen war."))
        } else {
            Err(tr!("Niet geïnstalleerd ({}).", "Not installed ({}).", "Nicht installiert ({})."; String::from_utf8_lossy(&out.stdout).trim().lines().last().map(str::to_string).unwrap_or_else(|| tr!("geweigerd", "refused", "abgelehnt"))))
        }
    }
    #[cfg(not(windows))]
    {
        Ok(format!(
            "sudo cp '{}' /usr/local/share/ca-certificates/boltstation-ca.crt && sudo update-ca-certificates\n\
             Chrome/Chromium op Linux gebruikt een eigen lijst: Instellingen → Privacy en beveiliging → Beveiliging → \
             Certificaten beheren → Certificaatautoriteiten → Importeren.",
            ca.display()
        ))
    }
}

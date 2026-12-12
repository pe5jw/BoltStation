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
}

impl Default for WebConfig {
    fn default() -> Self {
        WebConfig { enabled: false, https_port: DEFAULT_HTTPS_PORT, code: String::new() }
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
    let old = load();
    save(&c)?;
    if old.enabled != c.enabled || old.https_port != c.https_port || old.code != c.code {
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

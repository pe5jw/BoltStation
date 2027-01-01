//! Bewaakt de engine. Stopt hij vanzelf terwijl hij al draaide, dan herstart BoltStation hem en
//! verbindt de radio weer, ook als er alleen een tray-icoon is. De nieuwe engine begint altijd in
//! ontvangst: er wordt nooit iets opnieuw uitgezonden.
//!
//! Hooguit MAX_RESTARTS keer per WINDOW; daarna wacht BoltStation op de knop "Engine herstarten".
//! Een engine die nog niet klaar was met starten, is het werk van `engine_ready`.

use crate::engine::{http_get_json, http_post_json, http_status, Crash};
use crate::EngineState;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, Runtime};

const MAX_RESTARTS: usize = 3;
const WINDOW: Duration = Duration::from_secs(10 * 60);
const TICK: Duration = Duration::from_millis(500);
/// Zo lang blijft BoltStation proberen de radio terug te krijgen. De HL2 geeft zichzelf pas vrij
/// als hij een tijdje niets van de oude engine hoorde, en de eerste start rekent soms minuten.
const RADIO_TIMEOUT: Duration = Duration::from_secs(60);

/// Tijdstippen van de laatste herstarts.
#[derive(Default)]
struct Restarts(Vec<Instant>);

impl Restarts {
    /// Mag er nu weer een? Telt hem dan meteen mee.
    fn allow(&mut self, now: Instant) -> bool {
        self.0.retain(|t| now.duration_since(*t) < WINDOW);
        if self.0.len() >= MAX_RESTARTS {
            return false;
        }
        self.0.push(now);
        true
    }
}

/// Verbinding met de radio, om hem na een herstart weer te leggen.
#[derive(Clone, Debug, PartialEq)]
struct Radio {
    endpoint: String,
    sample_rate: u64,
}

impl Radio {
    /// Uit /api/state; None als er geen radio verbonden is.
    fn from_state(state: &serde_json::Value) -> Option<Self> {
        if state["status"] != "Connected" {
            return None;
        }
        let endpoint = state["endpoint"].as_str()?;
        Some(Radio {
            endpoint: if endpoint.contains(':') { endpoint.into() } else { format!("{endpoint}:1024") },
            sample_rate: state["sampleRate"].as_u64().unwrap_or(48_000),
        })
    }

    /// Zoals de knop Verbind. Zonder "force": heeft een ander programma de radio inmiddels, dan blijft die daar.
    fn request(&self) -> String {
        serde_json::json!({
            "endpoint": self.endpoint, "sampleRate": self.sample_rate, "boardId": 6, "force": false,
        })
        .to_string()
    }
}

pub fn start<R: Runtime>(app: AppHandle<R>) {
    let _ = std::thread::Builder::new().name("engine-watchdog".into()).spawn(move || {
        let mut restarts = Restarts::default();
        let mut radio: Option<Radio> = None;
        let mut tick = 0u32;
        loop {
            std::thread::sleep(TICK);
            tick = tick.wrapping_add(1);
            let Some(state) = app.try_state::<EngineState>() else { continue };
            let (port, managed, ready, crashed) = {
                let mut e = state.0.lock().unwrap();
                (e.port(), e.managed(), e.ready, e.crashed())
            };
            if !managed {
                continue; // engine van iemand anders, of BoltStation sluit af
            }
            if let Some(code) = crashed {
                recover(&state, code, &mut restarts, radio.as_ref());
            } else if !ready {
                if http_status(port, "/api/state") == Some(200) {
                    state.0.lock().unwrap().ready = true;
                }
            } else if tick % 4 == 0 {
                // geen antwoord: niets mee doen, dan is hij druk of net gestopt
                if let Some(s) = http_get_json(port, "/api/state") {
                    radio = Radio::from_state(&s);
                }
            }
        }
    });
}

fn recover(state: &EngineState, code: i32, restarts: &mut Restarts, radio: Option<&Radio>) {
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let restart = restarts.allow(Instant::now());
    eprintln!("BoltStation: engine gestopt (code {code}), herstarten: {restart}");
    {
        let mut e = state.0.lock().unwrap();
        let log = e.keep_console_log(at).map(|p| p.display().to_string());
        e.crash = Some(Crash { at, exit_code: Some(code), restarted: restart, radio: None, radio_lost: false, log });
        if !restart {
            e.ready = false; // tot iemand op de knop drukt
            return;
        }
    }
    // De poort moet gelijk blijven: de vensters, Not1MM en BoltCluster zoeken de engine daar.
    for _ in 0..20 {
        if state.0.lock().unwrap().port_free() {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    let port = {
        let mut e = state.0.lock().unwrap();
        if e.crashed().is_none() {
            return; // intussen met de hand herstart of afgesloten
        }
        e.stop();
        if let Err(err) = e.start() {
            eprintln!("BoltStation: {err}");
            return;
        }
        e.ready = true; // stopt hij nu al tijdens het starten, dan telt dat als de volgende crash
        e.port()
    };
    let Some(radio) = radio else { return };
    let back = reconnect(state, port, radio);
    let mut e = state.0.lock().unwrap();
    if let Some(c) = e.crash.as_mut().filter(|c| c.at == at) {
        c.radio = back.then(|| radio.endpoint.clone());
        c.radio_lost = !back;
    }
}

fn reconnect(state: &EngineState, port: u16, radio: &Radio) -> bool {
    let begin = Instant::now();
    while begin.elapsed() < RADIO_TIMEOUT {
        std::thread::sleep(Duration::from_secs(1));
        {
            let mut e = state.0.lock().unwrap();
            let gone = !e.managed() || e.port() != port || !e.info().running;
            if gone {
                return false; // afgesloten of weer gestopt; de bewaking gaat verder
            }
        }
        let Some(s) = http_get_json(port, "/api/state") else { continue };
        // ook goed als iemand sneller op Verbind drukte
        if Radio::from_state(&s).is_some() {
            return true;
        }
        if s["status"] != "Connecting" && dsp_ready(port) {
            http_post_json(port, "/api/connect", &radio.request());
        }
    }
    false
}

/// De engine antwoordt al voordat zijn DSP klaar is. Verbinden wacht daar dan op (engine-patch 17),
/// langer dan `http_post_json` geduld heeft; vraag het dus pas als hij klaar is.
fn dsp_ready(port: u16) -> bool {
    http_get_json(port, "/api/station/dsp-diagnostics")
        .is_some_and(|d| d["engine"].as_str().is_some_and(|e| e != "None"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hooguit_drie_keer_per_tien_minuten() {
        let t = Instant::now();
        let min = |m: u64| t + Duration::from_secs(60 * m);
        let mut r = Restarts::default();
        assert!(r.allow(min(0)) && r.allow(min(1)) && r.allow(min(2)));
        assert!(!r.allow(min(3)), "vierde keer binnen tien minuten");
        assert!(!r.allow(min(9)), "een geweigerde poging telt niet mee");
        assert!(r.allow(min(10)), "de eerste is tien minuten geleden");
        assert!(!r.allow(min(10)));
    }

    #[test]
    fn onthoudt_alleen_een_verbonden_radio() {
        let s = |status: &str| serde_json::json!({ "status": status, "endpoint": "192.168.1.20:1024", "sampleRate": 192000 });
        let r = Radio::from_state(&s("Connected")).unwrap();
        assert_eq!(r, Radio { endpoint: "192.168.1.20:1024".into(), sample_rate: 192_000 });
        for status in ["Disconnected", "Connecting", "Error"] {
            assert_eq!(Radio::from_state(&s(status)), None, "{status}");
        }
        let kaal = serde_json::json!({ "status": "Connected", "endpoint": "10.0.0.5" });
        assert_eq!(Radio::from_state(&kaal).unwrap().endpoint, "10.0.0.5:1024");
    }

    #[test]
    fn neemt_de_radio_niet_over_van_een_ander() {
        let r = Radio { endpoint: "10.0.0.5:1024".into(), sample_rate: 48_000 };
        let v: serde_json::Value = serde_json::from_str(&r.request()).unwrap();
        assert_eq!(v, serde_json::json!({ "endpoint": "10.0.0.5:1024", "sampleRate": 48000, "boardId": 6, "force": false }));
    }
}

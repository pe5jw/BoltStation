//! WSJT-X-koppeling: luistert op UDP (standaard 127.0.0.1:2237) naar de berichten
//! die WSJT-X stuurt. Een gelogde QSO (type 12, "Logged ADIF") wordt als
//! `wsjtx-qso`-gebeurtenis met de ADIF-tekst naar de vensters gestuurd; het
//! TRX-venster zet hem in het actieve log. Alleen ontvangen, nooit iets terugsturen.
//! Werkt voor alle WSJT-X-modes (FT8, FT4, JTTY, …).

use serde_json::Value;
use std::net::UdpSocket;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const MAGIC: u32 = 0xADBC_CBDA;

static GENERATION: AtomicU64 = AtomicU64::new(0);
static STATUS: Mutex<WsjtxStatus> = Mutex::new(WsjtxStatus::new());

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WsjtxStatus {
    listening: bool,
    address: String,
    error: Option<String>,
    /// laatste bericht van WSJT-X (unix ms), om te zien of er iets binnenkomt
    last_message_ms: u64,
    client_id: String,
    /// WSJT-X-mode en frequentie uit het laatste statusbericht
    mode: String,
    dial_hz: u64,
    qsos: u64,
}

impl WsjtxStatus {
    const fn new() -> Self {
        WsjtxStatus {
            listening: false,
            address: String::new(),
            error: None,
            last_message_ms: 0,
            client_id: String::new(),
            mode: String::new(),
            dial_hz: 0,
            qsos: 0,
        }
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

struct Reader<'a> {
    b: &'a [u8],
    p: usize,
}
impl<'a> Reader<'a> {
    fn u32(&mut self) -> Option<u32> {
        let v = self.b.get(self.p..self.p + 4)?;
        self.p += 4;
        Some(u32::from_be_bytes([v[0], v[1], v[2], v[3]]))
    }
    fn u64(&mut self) -> Option<u64> {
        let v = self.b.get(self.p..self.p + 8)?;
        self.p += 8;
        Some(u64::from_be_bytes(v.try_into().ok()?))
    }
    /// QByteArray met utf-8; 0xFFFFFFFF = leeg
    fn utf8(&mut self) -> Option<String> {
        let n = self.u32()?;
        if n == 0xFFFF_FFFF {
            return Some(String::new());
        }
        let v = self.b.get(self.p..self.p + n as usize)?;
        self.p += n as usize;
        Some(String::from_utf8_lossy(v).into_owned())
    }
}

fn settings() -> (bool, String) {
    let s = crate::logbook::log_settings();
    let w = s.get("wsjtx").cloned().unwrap_or(Value::Null);
    let enabled = w.get("enabled").and_then(Value::as_bool).unwrap_or(false);
    let port = w.get("port").and_then(Value::as_u64).filter(|p| (1..65536).contains(p)).unwrap_or(2237);
    (enabled, format!("127.0.0.1:{port}"))
}

/// (Her)starten volgens de instellingen in data/log/settings.json.
pub fn apply(app: &AppHandle) {
    let gen = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let (enabled, addr) = settings();
    {
        let mut st = STATUS.lock().unwrap();
        st.listening = false;
        st.error = None;
        st.address = addr.clone();
    }
    if !enabled {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        // even wachten zodat een vorige luisteraar de poort loslaat
        let mut sock = None;
        for _ in 0..10 {
            match UdpSocket::bind(&addr) {
                Ok(s) => {
                    sock = Some(s);
                    break;
                }
                Err(e) => {
                    STATUS.lock().unwrap().error = Some(format!("poort {addr} bezet of niet beschikbaar: {e}"));
                    std::thread::sleep(Duration::from_millis(300));
                }
            }
            if GENERATION.load(Ordering::SeqCst) != gen {
                return;
            }
        }
        let Some(sock) = sock else { return };
        let _ = sock.set_read_timeout(Some(Duration::from_millis(400)));
        {
            let mut st = STATUS.lock().unwrap();
            st.listening = true;
            st.error = None;
        }
        let mut buf = vec![0u8; 65536];
        while GENERATION.load(Ordering::SeqCst) == gen {
            let Ok((n, _from)) = sock.recv_from(&mut buf) else { continue };
            handle(&app, &buf[..n]);
        }
        STATUS.lock().unwrap().listening = false;
    });
}

#[derive(Debug, PartialEq)]
enum Msg {
    Status { id: String, dial: u64, mode: String },
    LoggedAdif { id: String, adif: String },
    Other { id: String },
}

fn parse(data: &[u8]) -> Option<Msg> {
    let mut r = Reader { b: data, p: 0 };
    if r.u32()? != MAGIC {
        return None;
    }
    let _schema = r.u32()?;
    let kind = r.u32()?;
    let id = r.utf8()?;
    Some(match kind {
        // Status: dial frequency (u64), mode (utf8), …
        1 => match (r.u64(), r.utf8()) {
            (Some(dial), Some(mode)) => Msg::Status { id, dial, mode },
            _ => Msg::Other { id },
        },
        // Logged ADIF
        12 => match r.utf8() {
            Some(adif) => Msg::LoggedAdif { id, adif },
            None => Msg::Other { id },
        },
        _ => Msg::Other { id },
    })
}

fn handle(app: &AppHandle, data: &[u8]) {
    let Some(msg) = parse(data) else { return };
    let mut st = STATUS.lock().unwrap();
    st.last_message_ms = now_ms();
    match msg {
        Msg::Status { id, dial, mode } => {
            st.client_id = id;
            st.dial_hz = dial;
            st.mode = mode;
        }
        Msg::LoggedAdif { id, adif } => {
            st.client_id = id.clone();
            st.qsos += 1;
            drop(st);
            let _ = app.emit("wsjtx-qso", serde_json::json!({ "id": id, "adif": adif }));
        }
        Msg::Other { id } => st.client_id = id,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(out: &mut Vec<u8>, v: &str) {
        out.extend_from_slice(&(v.len() as u32).to_be_bytes());
        out.extend_from_slice(v.as_bytes());
    }
    #[test]
    fn logged_adif_en_status() {
        let mut m = vec![];
        m.extend_from_slice(&MAGIC.to_be_bytes());
        m.extend_from_slice(&3u32.to_be_bytes());
        m.extend_from_slice(&12u32.to_be_bytes());
        s(&mut m, "WSJT-X");
        s(&mut m, "<adif_ver:5>3.1.0<EOH><call:5>DL1AB <mode:3>FT8<EOR>");
        assert_eq!(parse(&m), Some(Msg::LoggedAdif { id: "WSJT-X".into(), adif: "<adif_ver:5>3.1.0<EOH><call:5>DL1AB <mode:3>FT8<EOR>".into() }));
        let mut st = vec![];
        st.extend_from_slice(&MAGIC.to_be_bytes());
        st.extend_from_slice(&2u32.to_be_bytes());
        st.extend_from_slice(&1u32.to_be_bytes());
        s(&mut st, "WSJT-X");
        st.extend_from_slice(&14_074_000u64.to_be_bytes());
        s(&mut st, "FT8");
        assert_eq!(parse(&st), Some(Msg::Status { id: "WSJT-X".into(), dial: 14_074_000, mode: "FT8".into() }));
        assert_eq!(parse(b"junk"), None);
    }
}

#[tauri::command]
pub fn wsjtx_status() -> WsjtxStatus {
    STATUS.lock().unwrap().clone()
}

#[tauri::command]
pub fn wsjtx_apply(app: AppHandle) {
    apply(&app);
}

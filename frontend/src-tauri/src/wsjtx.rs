//! WSJT-X-koppeling: luistert op UDP (standaard 127.0.0.1:2237) naar de berichten
//! die WSJT-X stuurt. Een gelogde QSO (type 12, "Logged ADIF") wordt als
//! `wsjtx-qso`-gebeurtenis met de ADIF-tekst naar de vensters gestuurd; het
//! TRX-venster zet hem in het actieve log. Decodes (type 2) gaan als `wsjtx-decode`
//! naar het Decoder-venster. Terugsturen alleen op een klik van de gebruiker:
//! Reply (type 4, een station antwoorden) en Halt Tx (type 8), naar het adres
//! waar WSJT-X vandaan stuurde (loopback).
//! Werkt voor alle WSJT-X-modes (FT8, FT4, JTTY, …).

use serde_json::Value;
use std::collections::VecDeque;
use std::net::{SocketAddr, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const MAGIC: u32 = 0xADBC_CBDA;

static GENERATION: AtomicU64 = AtomicU64::new(0);
static STATUS: Mutex<WsjtxStatus> = Mutex::new(WsjtxStatus::new());
/// luisterende socket + afzender van WSJT-X, om Reply/Halt terug te sturen
static PEER: Mutex<Option<(Arc<UdpSocket>, SocketAddr, u32)>> = Mutex::new(None);
/// laatste decodes, voor een venster dat later opent
static DECODES: Mutex<VecDeque<Decode>> = Mutex::new(VecDeque::new());
const MAX_DECODES: usize = 400;

/// Eén decode zoals WSJT-X hem stuurt (type 2); ook nodig om terug te antwoorden.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Decode {
    pub id: String,
    pub new: bool,
    /// ms sinds middernacht UTC
    pub time_ms: u32,
    pub snr: i32,
    pub dt: f64,
    pub df: u32,
    /// modeteken van WSJT-X ("~" FT8, "+" FT4, …); ongewijzigd terugsturen
    pub mode: String,
    pub message: String,
    pub low_confidence: bool,
    pub off_air: bool,
}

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
    dx_call: String,
    tx_enabled: bool,
    transmitting: bool,
    decoding: bool,
    tx_df: u32,
    rx_df: u32,
    de_call: String,
    tx_message: String,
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
            dx_call: String::new(),
            tx_enabled: false,
            transmitting: false,
            decoding: false,
            tx_df: 0,
            rx_df: 0,
            de_call: String::new(),
            tx_message: String::new(),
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
    fn u8(&mut self) -> Option<u8> {
        let v = *self.b.get(self.p)?;
        self.p += 1;
        Some(v)
    }
    fn bool(&mut self) -> Option<bool> {
        self.u8().map(|v| v != 0)
    }
    fn i32(&mut self) -> Option<i32> {
        self.u32().map(|v| v as i32)
    }
    fn f64(&mut self) -> Option<f64> {
        self.u64().map(f64::from_bits)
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
                    STATUS.lock().unwrap().error = Some(tr!("poort {addr} bezet of niet beschikbaar: {e}", "port {addr} in use or unavailable: {e}", "Port {addr} belegt oder nicht verfügbar: {e}"));
                    std::thread::sleep(Duration::from_millis(300));
                }
            }
            if GENERATION.load(Ordering::SeqCst) != gen {
                return;
            }
        }
        let Some(sock) = sock else { return };
        let _ = sock.set_read_timeout(Some(Duration::from_millis(400)));
        let sock = Arc::new(sock);
        {
            let mut st = STATUS.lock().unwrap();
            st.listening = true;
            st.error = None;
        }
        let mut buf = vec![0u8; 65536];
        while GENERATION.load(Ordering::SeqCst) == gen {
            let Ok((n, from)) = sock.recv_from(&mut buf) else { continue };
            if let Some(schema) = schema_of(&buf[..n]) {
                *PEER.lock().unwrap() = Some((sock.clone(), from, schema));
            }
            handle(&app, &buf[..n]);
        }
        STATUS.lock().unwrap().listening = false;
        *PEER.lock().unwrap() = None;
    });
}

#[derive(Debug, PartialEq, Default)]
struct StatusMsg {
    dial: u64,
    mode: String,
    dx_call: String,
    tx_enabled: bool,
    transmitting: bool,
    decoding: bool,
    rx_df: u32,
    tx_df: u32,
    de_call: String,
    tx_message: String,
}

#[derive(Debug, PartialEq)]
enum Msg {
    Status { id: String, st: StatusMsg },
    Decode(Decode),
    Clear { id: String },
    LoggedAdif { id: String, adif: String },
    Other { id: String },
}

fn schema_of(data: &[u8]) -> Option<u32> {
    let mut r = Reader { b: data, p: 0 };
    (r.u32()? == MAGIC).then_some(())?;
    r.u32()
}

/// Statusbericht: velden na dial en mode zijn in latere schema's toegevoegd,
/// dus alles wat ontbreekt blijft leeg.
fn parse_status(r: &mut Reader) -> Option<StatusMsg> {
    let mut st = StatusMsg { dial: r.u64()?, mode: r.utf8()?, ..Default::default() };
    (|| {
        st.dx_call = r.utf8()?;
        let _report = r.utf8()?;
        let _tx_mode = r.utf8()?;
        st.tx_enabled = r.bool()?;
        st.transmitting = r.bool()?;
        st.decoding = r.bool()?;
        st.rx_df = r.u32()?;
        st.tx_df = r.u32()?;
        st.de_call = r.utf8()?;
        let _de_grid = r.utf8()?;
        let _dx_grid = r.utf8()?;
        let _watchdog = r.bool()?;
        let _sub_mode = r.utf8()?;
        let _fast = r.bool()?;
        let _special = r.u8()?;
        let _ftol = r.u32()?;
        let _tr = r.u32()?;
        let _config = r.utf8()?;
        st.tx_message = r.utf8()?;
        Some(())
    })();
    Some(st)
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
        1 => match parse_status(&mut r) {
            Some(st) => Msg::Status { id, st },
            None => Msg::Other { id },
        },
        // Decode
        2 => {
            let d = (|| {
                Some(Decode {
                    id: id.clone(),
                    new: r.bool()?,
                    time_ms: r.u32()?,
                    snr: r.i32()?,
                    dt: r.f64()?,
                    df: r.u32()?,
                    mode: r.utf8()?,
                    message: r.utf8()?,
                    low_confidence: r.bool().unwrap_or(false),
                    off_air: r.bool().unwrap_or(false),
                })
            })();
            match d {
                Some(d) => Msg::Decode(d),
                None => Msg::Other { id },
            }
        }
        // Clear (band-activiteit gewist)
        3 => Msg::Clear { id },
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
        Msg::Status { id, st: m } => {
            st.client_id = id;
            st.dial_hz = m.dial;
            st.mode = m.mode;
            st.dx_call = m.dx_call;
            st.tx_enabled = m.tx_enabled;
            st.transmitting = m.transmitting;
            st.decoding = m.decoding;
            st.rx_df = m.rx_df;
            st.tx_df = m.tx_df;
            st.de_call = m.de_call;
            st.tx_message = m.tx_message;
            let snapshot = st.clone();
            drop(st);
            let _ = app.emit("wsjtx-status", snapshot);
        }
        Msg::Decode(d) => {
            st.client_id = d.id.clone();
            drop(st);
            {
                let mut q = DECODES.lock().unwrap();
                q.push_back(d.clone());
                while q.len() > MAX_DECODES {
                    q.pop_front();
                }
            }
            let _ = app.emit("wsjtx-decode", d);
        }
        Msg::Clear { id } => {
            st.client_id = id;
            drop(st);
            DECODES.lock().unwrap().clear();
            let _ = app.emit("wsjtx-clear", ());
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

// ── naar WSJT-X ──────────────────────────────────────────────────────────

fn w_u32(out: &mut Vec<u8>, v: u32) {
    out.extend_from_slice(&v.to_be_bytes());
}
fn w_str(out: &mut Vec<u8>, v: &str) {
    w_u32(out, v.len() as u32);
    out.extend_from_slice(v.as_bytes());
}
fn header(kind: u32, schema: u32, id: &str) -> Vec<u8> {
    let mut m = vec![];
    w_u32(&mut m, MAGIC);
    w_u32(&mut m, schema);
    w_u32(&mut m, kind);
    w_str(&mut m, id);
    m
}

/// Reply (type 4): alsof op de decode is gedubbelklikt.
fn encode_reply(d: &Decode, schema: u32, modifiers: u8) -> Vec<u8> {
    let mut m = header(4, schema, &d.id);
    w_u32(&mut m, d.time_ms);
    w_u32(&mut m, d.snr as u32);
    m.extend_from_slice(&d.dt.to_bits().to_be_bytes());
    w_u32(&mut m, d.df);
    w_str(&mut m, &d.mode);
    w_str(&mut m, &d.message);
    m.push(d.low_confidence as u8);
    m.push(modifiers);
    m
}

/// Halt Tx (type 8). `auto_only`: alleen "Enable Tx" uit, een lopende uitzending afmaken.
fn encode_halt(id: &str, schema: u32, auto_only: bool) -> Vec<u8> {
    let mut m = header(8, schema, id);
    m.push(auto_only as u8);
    m
}

fn send(msg: impl FnOnce(u32, &str) -> Vec<u8>) -> Result<(), String> {
    let peer = PEER.lock().unwrap().clone();
    let Some((sock, to, schema)) = peer else {
        return Err(tr!("WSJT-X is nog niet verbonden (geen berichten ontvangen).", "WSJT-X is not connected yet (no messages received).", "WSJT-X ist noch nicht verbunden (keine Nachrichten empfangen)."));
    };
    let id = STATUS.lock().unwrap().client_id.clone();
    sock.send_to(&msg(schema, &id), to).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn wsjtx_decodes() -> Vec<Decode> {
    DECODES.lock().unwrap().iter().cloned().collect()
}

#[tauri::command]
pub fn wsjtx_reply(decode: Decode, shift: Option<bool>) -> Result<(), String> {
    // Qt::ShiftModifier = 0x02 (antwoorden zonder Tx in te schakelen, zoals Shift+dubbelklik)
    let modifiers = if shift.unwrap_or(false) { 0x02 } else { 0x00 };
    send(|schema, _| encode_reply(&decode, schema, modifiers))
}

#[tauri::command]
pub fn wsjtx_halt(auto_only: Option<bool>) -> Result<(), String> {
    send(|schema, id| encode_halt(id, schema, auto_only.unwrap_or(false)))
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
        assert_eq!(
            parse(&st),
            Some(Msg::Status { id: "WSJT-X".into(), st: StatusMsg { dial: 14_074_000, mode: "FT8".into(), ..Default::default() } })
        );
        assert_eq!(parse(b"junk"), None);
    }

    #[test]
    fn decode_heen_en_reply_terug() {
        let d = Decode {
            id: "WSJT-X - BoltStation".into(),
            new: true,
            time_ms: 45_015_000,
            snr: -12,
            dt: 0.3,
            df: 1234,
            mode: "~".into(),
            message: "CQ DL1ABC JO62".into(),
            low_confidence: false,
            off_air: false,
        };
        // decode zoals WSJT-X hem stuurt
        let mut m = header(2, 3, &d.id);
        m.push(1);
        w_u32(&mut m, d.time_ms);
        w_u32(&mut m, d.snr as u32);
        m.extend_from_slice(&d.dt.to_bits().to_be_bytes());
        w_u32(&mut m, d.df);
        w_str(&mut m, &d.mode);
        w_str(&mut m, &d.message);
        m.push(0);
        m.push(0);
        assert_eq!(parse(&m), Some(Msg::Decode(d.clone())));
        // reply: zelfde velden, type 4, plus modifiers
        let r = encode_reply(&d, 3, 0);
        let mut rd = Reader { b: &r, p: 0 };
        assert_eq!(rd.u32(), Some(MAGIC));
        assert_eq!(rd.u32(), Some(3));
        assert_eq!(rd.u32(), Some(4));
        assert_eq!(rd.utf8().as_deref(), Some("WSJT-X - BoltStation"));
        assert_eq!(rd.u32(), Some(45_015_000));
        assert_eq!(rd.i32(), Some(-12));
        assert_eq!(rd.f64(), Some(0.3));
        assert_eq!(rd.u32(), Some(1234));
        assert_eq!(rd.utf8().as_deref(), Some("~"));
        assert_eq!(rd.utf8().as_deref(), Some("CQ DL1ABC JO62"));
        assert_eq!(rd.bool(), Some(false));
        assert_eq!(rd.u8(), Some(0));
        assert_eq!(rd.p, r.len());
        // halt
        let h = encode_halt("X", 2, true);
        assert_eq!(&h[h.len() - 1..], &[1]);
    }

    #[test]
    fn volledige_status() {
        let mut m = header(1, 3, "X");
        m.extend_from_slice(&7_074_000u64.to_be_bytes());
        w_str(&mut m, "FT8");
        w_str(&mut m, "DL1ABC");
        w_str(&mut m, "-10");
        w_str(&mut m, "FT8");
        m.extend_from_slice(&[1, 1, 0]);
        w_u32(&mut m, 1500);
        w_u32(&mut m, 1200);
        w_str(&mut m, "PE5JW");
        w_str(&mut m, "JO32");
        w_str(&mut m, "JO62");
        m.push(0);
        w_str(&mut m, "");
        m.push(0);
        m.push(0);
        w_u32(&mut m, 20);
        w_u32(&mut m, 15);
        w_str(&mut m, "Default");
        w_str(&mut m, "DL1ABC PE5JW JO32");
        let Some(Msg::Status { st, .. }) = parse(&m) else { panic!() };
        assert_eq!(st.dx_call, "DL1ABC");
        assert!(st.tx_enabled && st.transmitting && !st.decoding);
        assert_eq!((st.rx_df, st.tx_df), (1500, 1200));
        assert_eq!(st.de_call, "PE5JW");
        assert_eq!(st.tx_message, "DL1ABC PE5JW JO32");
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

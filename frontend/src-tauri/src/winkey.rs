//! Winkeyer-emulatie via TCP (WK2-protocol van K1EL, het deel dat loggers als
//! N1MM, DXLog en Win-Test gebruiken). Een logger praat met een COM-poort; de
//! koppeling COM ↔ TCP (com0com + com2tcp, HW VSP3, …) regelt de gebruiker.
//!
//! Tekst wordt verzameld en als CW-opdracht naar de engine gestuurd
//! (/api/cw/send). Snelheidswissels halverwege (>>> / <<< in N1MM) splitsen de
//! tekst in delen met elk hun eigen snelheid. De bezig-status en de echo van
//! verzonden tekens worden uit de Morse-timing berekend.
//!
//! RTTY (WK3.1): staat de radio op DIGL/DIGU, dan gaat de tekst naar de
//! RTTY-zender van BoltStation (AFSK, hoofdvenster) in plaats van naar CW.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// WK3.1: zelfde commando's als WK2 plus RTTY (FSK); loggers bieden RTTY dan aan
const WK_VERSION: u8 = 31;
const ST_BASE: u8 = 0xC0;
const ST_BUSY: u8 = 0x04;
/// vertraging tussen opdracht en eerste toon (MOX, break-in), geschat
const LEAD_MS: u64 = 250;
/// tekens die binnen deze tijd na elkaar komen horen bij dezelfde opdracht
const GATHER_MS: u64 = 40;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WinkeyConfig {
    pub enabled: bool,
    pub port: u16,
    pub lan: bool,
}
impl Default for WinkeyConfig {
    fn default() -> Self {
        WinkeyConfig { enabled: false, port: 4545, lan: false }
    }
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct WinkeyStatus {
    pub listening: bool,
    pub address: String,
    pub client: Option<String>,
    pub host_open: bool,
    pub wpm: u32,
    pub sent: u64,
    /// laatst gebruikt: CW of RTTY
    pub mode: String,
    pub error: Option<String>,
}

static STATUS: Mutex<Option<WinkeyStatus>> = Mutex::new(None);
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn cfg_path() -> std::path::PathBuf {
    crate::engine::data_dir().join("winkey.json")
}
fn load_cfg() -> WinkeyConfig {
    std::fs::read_to_string(cfg_path()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}
fn status_mut<R>(f: impl FnOnce(&mut WinkeyStatus) -> R) -> R {
    let mut g = STATUS.lock().unwrap();
    f(g.get_or_insert_with(WinkeyStatus::default))
}

// ── Morse-timing (zelfde tabel als de engine voor de lengte) ─────────────

fn morse_units(c: char) -> Option<u32> {
    // elementen: punt 1, streep 3, + 1 eenheid stilte na elk element (min. de laatste)
    let p = match c {
        'A' => ".-", 'B' => "-...", 'C' => "-.-.", 'D' => "-..", 'E' => ".", 'F' => "..-.", 'G' => "--.", 'H' => "....",
        'I' => "..", 'J' => ".---", 'K' => "-.-", 'L' => ".-..", 'M' => "--", 'N' => "-.", 'O' => "---", 'P' => ".--.",
        'Q' => "--.-", 'R' => ".-.", 'S' => "...", 'T' => "-", 'U' => "..-", 'V' => "...-", 'W' => ".--", 'X' => "-..-",
        'Y' => "-.--", 'Z' => "--..", '0' => "-----", '1' => ".----", '2' => "..---", '3' => "...--", '4' => "....-",
        '5' => ".....", '6' => "-....", '7' => "--...", '8' => "---..", '9' => "----.", '.' => ".-.-.-", ',' => "--..--",
        '?' => "..--..", '/' => "-..-.", '-' => "-....-", '=' => "-...-", '+' => ".-.-.", '(' => "-.--.", '*' => "...-.-",
        '%' => ".-...", '\\' => "-...-.-", '!' => "...-.", ':' => "---...", ';' => "-.-.-.", '@' => ".--.-.",
        _ => return None,
    };
    Some(p.chars().map(|e| if e == '.' { 1 } else { 3 }).sum::<u32>() + p.len() as u32 - 1)
}

/// Per teken het moment (ms vanaf de start) waarop het klaar is, plus de totale duur.
fn char_times(text: &str, wpm: u32) -> (Vec<(char, u64)>, u64) {
    let unit = 1200.0 / wpm.clamp(5, 99) as f64;
    let mut t = 0f64;
    let mut out = Vec::new();
    let mut word_start = true;
    for c in text.chars() {
        if c == ' ' {
            if !word_start {
                t += 7.0 * unit;
            }
            word_start = true;
            out.push((c, t as u64));
            continue;
        }
        let Some(u) = morse_units(c) else { continue };
        if !word_start {
            t += 3.0 * unit;
        }
        word_start = false;
        t += u as f64 * unit;
        out.push((c, t as u64));
    }
    (out, t as u64)
}

/// Wat de engine van een WinKey-teken kan maken (hoofdletters, bekende tekens).
fn engine_char(b: u8) -> Option<char> {
    let c = (b as char).to_ascii_uppercase();
    match c {
        ' ' | 'A'..='Z' | '0'..='9' | '.' | ',' | '?' | '/' | '-' | '=' | '+' | '(' | '*' | '%' | '\\' | '!' | ':' | ';' | '@' => Some(c),
        // WinKey: '|' = halve pauze, '<' '>' komen in N1MM niet als tekst; overige weglaten
        _ => None,
    }
}

fn prosign(a: u8, b: u8) -> Option<char> {
    match ((a as char).to_ascii_uppercase(), (b as char).to_ascii_uppercase()) {
        ('A', 'R') => Some('+'),
        ('B', 'T') => Some('='),
        ('K', 'N') => Some('('),
        ('S', 'K') => Some('*'),
        ('A', 'S') => Some('%'),
        ('B', 'K') => Some('\\'),
        ('S', 'N') => Some('!'),
        _ => None,
    }
}

// ── Protocol ────────────────────────────────────────────────────────────

/// Uitgaande actie naar de engine.
#[derive(Debug, PartialEq)]
enum Action {
    Send { text: String, wpm: u32 },
    Abort,
}

/// Toestand van één verbinding. Los van netwerk en klok, zodat hij te testen is.
struct Wk {
    pending: Vec<u8>,
    need: usize,
    host_open: bool,
    base_wpm: u32,
    buffered_wpm: Option<u32>,
    mode: u8,
    text: String,
    text_wpm: u32,
    out: Vec<u8>,
    actions: Vec<Action>,
}

impl Wk {
    fn new(wpm: u32) -> Wk {
        Wk { pending: vec![], need: 0, host_open: false, base_wpm: wpm, buffered_wpm: None, mode: 0, text: String::new(), text_wpm: wpm, out: vec![], actions: vec![] }
    }
    fn cur_wpm(&self) -> u32 {
        self.buffered_wpm.unwrap_or(self.base_wpm)
    }
    /// verzamelde tekst als opdracht klaarzetten
    fn flush(&mut self) {
        if !self.text.trim().is_empty() {
            self.actions.push(Action::Send { text: std::mem::take(&mut self.text), wpm: self.text_wpm });
        } else {
            self.text.clear();
        }
    }
    fn add_char(&mut self, c: char) {
        if self.text.is_empty() {
            self.text_wpm = self.cur_wpm();
        } else if self.text_wpm != self.cur_wpm() {
            self.flush();
            self.text_wpm = self.cur_wpm();
        }
        self.text.push(c);
    }
    /// aantal parameterbytes na een commando (admin heeft een subcommando)
    fn params(cmd: u8, sub: Option<u8>) -> Option<usize> {
        Some(match cmd {
            0x00 => match sub {
                None => return None,
                Some(0x04 | 0x0E | 0x0F | 0x16 | 0x19) => 1,
                Some(0x13) => 2,
                Some(0x0D) => 256,
                Some(_) => 0,
            },
            0x01 | 0x02 | 0x03 | 0x06 | 0x09 | 0x0B | 0x0C | 0x0D | 0x0E | 0x10 | 0x11 | 0x12 | 0x14 | 0x17 => 1,
            0x04 => 2,
            0x05 => 3,
            0x0F => 15,
            0x16 => 1, // pointer: subcommando 3 heeft nog één byte, zie hieronder
            0x18 | 0x19 | 0x1A | 0x1C | 0x1D => 1,
            0x1B => 2,
            _ => 0,
        })
    }

    fn feed(&mut self, b: u8) {
        if self.need > 0 || !self.pending.is_empty() {
            self.pending.push(b);
            let cmd = self.pending[0];
            // admin: eerst het subcommando, dan pas weten we hoeveel er nog komt
            if cmd == 0x00 && self.pending.len() == 2 {
                self.need = Self::params(0, Some(b)).unwrap_or(0);
                if self.need == 0 {
                    self.exec();
                }
                return;
            }
            if cmd == 0x16 && self.pending.len() == 2 && b == 0x03 {
                self.need = 1;
                return;
            }
            self.need = self.need.saturating_sub(1);
            if self.need == 0 {
                self.exec();
            }
            return;
        }
        if b >= 0x20 {
            // tekst
            if let Some(c) = engine_char(b) {
                self.add_char(c);
            }
            return;
        }
        self.pending.push(b);
        match Self::params(b, None) {
            None => self.need = 1, // admin: wacht op subcommando
            Some(0) => self.exec(),
            Some(n) => self.need = n,
        }
    }

    fn exec(&mut self) {
        let p = std::mem::take(&mut self.pending);
        self.need = 0;
        match p[0] {
            0x00 => match p[1] {
                0x01 => *self = Wk::new(self.base_wpm), // reset
                0x02 => {
                    self.host_open = true;
                    self.out.push(WK_VERSION);
                }
                0x03 => {
                    self.host_open = false;
                    self.flush();
                }
                0x04 => self.out.push(p[2]), // echo-test
                0x07 => {
                    // "get values": 15 bytes met de huidige instellingen
                    let mut v = [0u8; 15];
                    v[0] = self.mode;
                    v[1] = self.base_wpm as u8;
                    v[2] = 5; // sidetone
                    v[3] = 50; // weging
                    v[6] = 5; // pot min
                    v[7] = 40; // pot bereik
                    v[9] = 50; // ratio
                    v[12] = 10;
                    self.out.extend_from_slice(&v);
                }
                0x09 | 0x17 => self.out.push(0), // minor-versie
                0x18 => self.out.push(0x01), // IC-type: SMT
                0x0C => self.out.extend(std::iter::repeat(0).take(256)), // EEPROM-dump
                0x15 => self.out.push(0), // Vcc
                _ => {}
            },
            0x02 => {
                // snelheid (0 = potmeter: dan de huidige houden)
                if p[1] >= 5 {
                    self.base_wpm = p[1] as u32;
                }
            }
            0x07 => self.out.push(0x80 | (self.base_wpm.saturating_sub(5).min(31) as u8)),
            0x08 => {
                self.text.pop();
            }
            0x0A => {
                // buffer wissen (Esc in N1MM)
                self.text.clear();
                self.buffered_wpm = None;
                self.actions.push(Action::Abort);
            }
            0x0E => self.mode = p[1],
            0x15 => {} // status: de verbinding stuurt die zelf
            0x1B => match prosign(p[1], p[2]) {
                Some(c) => self.add_char(c),
                None => {
                    for b in [p[1], p[2]] {
                        if let Some(c) = engine_char(b) {
                            self.add_char(c)
                        }
                    }
                }
            },
            0x1C => {
                if p[1] >= 5 {
                    self.buffered_wpm = Some(p[1] as u32);
                }
            }
            0x1E => self.buffered_wpm = None,
            // PTT (0x18), key immediate (0x0B), wachten, sidetone, gewicht enz.:
            // de engine regelt zenden/ontvangen en het CW-geluid zelf
            _ => {}
        }
    }
    fn echo_on(&self) -> bool {
        self.mode & 0x04 != 0
    }
}

// ── Server ───────────────────────────────────────────────────────────────

fn engine_port(app: &AppHandle) -> u16 {
    app.state::<crate::EngineState>().0.lock().unwrap().port()
}

fn http_get_json(port: u16, path: &str) -> Option<serde_json::Value> {
    let mut s = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(500)).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    write!(s, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").ok()?;
    let mut r = String::new();
    s.read_to_string(&mut r).ok()?;
    serde_json::from_str(r.split("\r\n\r\n").nth(1)?).ok()
}

fn engine_mode(app: &AppHandle) -> String {
    http_get_json(engine_port(app), "/api/state")
        .and_then(|v| v.get("mode").and_then(|m| m.as_str()).map(String::from))
        .unwrap_or_default()
}

/// RTTY 45,45 Bd, 1 start + 5 data + 1,5 stop = 7,5 bits per teken
fn rtty_times(text: &str) -> (Vec<(char, u64)>, u64) {
    let per = 7.5 * 1000.0 / 45.45;
    let v: Vec<(char, u64)> = text.chars().enumerate().map(|(i, c)| (c, ((i + 1) as f64 * per) as u64)).collect();
    let total = v.last().map(|x| x.1).unwrap_or(0);
    (v, total)
}

fn cw_wpm(app: &AppHandle) -> u32 {
    let port = engine_port(app);
    (|| -> Option<u32> {
        let mut s = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(500)).ok()?;
        s.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
        write!(s, "GET /api/cw/settings HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").ok()?;
        let mut r = String::new();
        s.read_to_string(&mut r).ok()?;
        let body = r.split("\r\n\r\n").nth(1)?;
        let v: serde_json::Value = serde_json::from_str(body).ok()?;
        v.get("wpm")?.as_u64().map(|x| x as u32)
    })()
    .unwrap_or(20)
}

fn serve(app: AppHandle, mut s: TcpStream, gen: u64) {
    let peer = s.peer_addr().map(|a| a.to_string()).unwrap_or_default();
    status_mut(|st| {
        st.client = Some(peer.clone());
        st.error = None;
    });
    let _ = s.set_nodelay(true);
    let _ = s.set_read_timeout(Some(Duration::from_millis(10)));
    let mut wk = Wk::new(cw_wpm(&app));
    let mut busy_until = Instant::now();
    let mut echo: VecDeque<(Instant, u8)> = VecDeque::new();
    let mut last_status: Option<u8> = None;
    let mut last_byte = Instant::now();
    let mut buf = [0u8; 512];
    loop {
        if GENERATION.load(Ordering::SeqCst) != gen {
            break;
        }
        match s.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                for &b in &buf[..n] {
                    wk.feed(b);
                }
                last_byte = Instant::now();
            }
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
        // tekst die even stil ligt (of bij afsluiten) wordt een opdracht
        if !wk.text.is_empty() && last_byte.elapsed() >= Duration::from_millis(GATHER_MS) {
            wk.flush();
        }
        let now = Instant::now();
        for a in std::mem::take(&mut wk.actions) {
            let port = engine_port(&app);
            match a {
                Action::Send { text, wpm } => {
                    let mode = engine_mode(&app);
                    let rtty = mode.starts_with("DIG");
                    let ok = if rtty {
                        // naar de RTTY-zender in het hoofdvenster (AFSK)
                        app.emit("winkey-rtty", text.clone()).map_err(|e| e.to_string())
                    } else if mode.starts_with("CW") || mode.is_empty() {
                        let body = serde_json::json!({ "text": text, "wpm": wpm }).to_string();
                        match crate::engine::http_post_json(port, "/api/cw/send", &body) {
                            Some(200..=299) => Ok(()),
                            Some(c) => Err(tr!("engine weigerde CW (HTTP {c})", "engine refused CW (HTTP {c})", "Engine hat CW abgelehnt (HTTP {c})")),
                            None => Err(tr!("engine niet bereikbaar", "engine not reachable", "Engine nicht erreichbar")),
                        }
                    } else {
                        Err(tr!("radio staat op {mode}: zet hem op CW (of DIGL/DIGU voor RTTY)", "radio is in {mode}: set it to CW (or DIGL/DIGU for RTTY)", "Radio steht auf {mode}: auf CW stellen (oder DIGL/DIGU für RTTY)"))
                    };
                    match ok {
                        Ok(()) => {
                            let lead = if rtty { 600 } else { LEAD_MS };
                            let start = busy_until.max(now + Duration::from_millis(lead));
                            let (times, total) = if rtty { rtty_times(&text) } else { char_times(&text, wpm) };
                            if wk.echo_on() {
                                for (c, t) in times {
                                    echo.push_back((start + Duration::from_millis(t), c as u8));
                                }
                            }
                            busy_until = start + Duration::from_millis(total);
                            status_mut(|st| {
                                st.sent += 1;
                                st.error = None;
                                st.mode = if rtty { "RTTY".into() } else { "CW".into() };
                            });
                        }
                        Err(e) => status_mut(|st| st.error = Some(e)),
                    }
                }
                Action::Abort => {
                    let _ = crate::engine::http_post_json(port, "/api/cw/abort", "{}");
                    let _ = app.emit("winkey-rtty-stop", ());
                    busy_until = now;
                    echo.clear();
                }
            }
        }
        // echo van verzonden tekens en de bezig-status
        let mut out = std::mem::take(&mut wk.out);
        while echo.front().is_some_and(|e| e.0 <= now) {
            out.push(echo.pop_front().unwrap().1);
        }
        if wk.host_open {
            let st = ST_BASE | if now < busy_until || !wk.text.is_empty() { ST_BUSY } else { 0 };
            if last_status != Some(st) {
                out.push(st);
                last_status = Some(st);
            }
        } else {
            last_status = None;
        }
        if !out.is_empty() && s.write_all(&out).is_err() {
            break;
        }
        status_mut(|st| {
            st.host_open = wk.host_open;
            st.wpm = wk.cur_wpm();
        });
    }
    status_mut(|st| {
        st.client = None;
        st.host_open = false;
    });
}

pub fn apply(app: &AppHandle) {
    let gen = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let cfg = load_cfg();
    let addr = format!("{}:{}", if cfg.lan { "0.0.0.0" } else { "127.0.0.1" }, cfg.port);
    *STATUS.lock().unwrap() = Some(WinkeyStatus { address: addr.clone(), ..Default::default() });
    if !cfg.enabled {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let mut listener = None;
        for _ in 0..10 {
            match TcpListener::bind(&addr) {
                Ok(l) => {
                    listener = Some(l);
                    break;
                }
                Err(e) => {
                    status_mut(|st| st.error = Some(tr!("poort {addr} bezet of niet beschikbaar: {e}", "port {addr} in use or unavailable: {e}", "Port {addr} belegt oder nicht verfügbar: {e}")));
                    std::thread::sleep(Duration::from_millis(300));
                }
            }
        }
        let Some(l) = listener else { return };
        let _ = l.set_nonblocking(true);
        status_mut(|st| {
            st.listening = true;
            st.error = None;
        });
        while GENERATION.load(Ordering::SeqCst) == gen {
            match l.accept() {
                Ok((s, _)) => {
                    let _ = s.set_nonblocking(false);
                    // één logger tegelijk (zoals een echte Winkeyer)
                    serve(app.clone(), s, gen);
                }
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
        }
        status_mut(|st| st.listening = false);
    });
}

#[tauri::command]
pub fn winkey_get() -> WinkeyConfig {
    load_cfg()
}

#[tauri::command]
pub fn winkey_set(app: AppHandle, config: WinkeyConfig) -> Result<(), String> {
    std::fs::write(cfg_path(), serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    apply(&app);
    Ok(())
}

#[tauri::command]
pub fn winkey_status() -> WinkeyStatus {
    STATUS.lock().unwrap().clone().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(bytes: &[u8]) -> Wk {
        let mut w = Wk::new(25);
        for &b in bytes {
            w.feed(b);
        }
        w
    }

    #[test]
    fn host_open_geeft_versie() {
        let w = run(&[0x00, 0x02]);
        assert!(w.host_open);
        assert_eq!(w.out, vec![WK_VERSION]);
    }

    #[test]
    fn tekst_en_snelheid() {
        let mut w = run(&[0x00, 0x02, 0x02, 28]);
        for b in b"cq test pe5jw " {
            w.feed(*b);
        }
        w.flush();
        assert_eq!(w.actions, vec![Action::Send { text: "CQ TEST PE5JW ".into(), wpm: 28 }]);
    }

    /// N1MM ">>>5NN<<<": snelheid tussendoor omhoog en terug
    #[test]
    fn gebufferde_snelheid_splitst() {
        let mut w = run(&[0x02, 25]);
        for b in b"TU " {
            w.feed(*b);
        }
        w.feed(0x1C);
        w.feed(31);
        for b in b"5NN " {
            w.feed(*b);
        }
        w.feed(0x1E);
        for b in b"14" {
            w.feed(*b);
        }
        w.flush();
        assert_eq!(
            w.actions,
            vec![
                Action::Send { text: "TU ".into(), wpm: 25 },
                Action::Send { text: "5NN ".into(), wpm: 31 },
                Action::Send { text: "14".into(), wpm: 25 },
            ]
        );
    }

    #[test]
    fn wissen_en_prosign() {
        let mut w = run(&[b'C', b'Q', 0x0A]);
        assert_eq!(w.actions, vec![Action::Abort]);
        assert!(w.text.is_empty());
        w.actions.clear();
        for b in [0x1B, b'A', b'R', 0x1B, b'X', b'Y'] {
            w.feed(b);
        }
        assert_eq!(w.text, "+XY");
    }

    #[test]
    fn parameters_worden_overgeslagen() {
        // gewicht, PTT lead/tail, pot-setup, load defaults (15), sidetone; daarna tekst
        let mut bytes = vec![0x03, 50, 0x04, 1, 2, 0x05, 5, 35, 255, 0x0F];
        bytes.extend([0u8; 15]);
        bytes.extend([0x01, 5, 0x00, 0x04, 0x55, b'K']);
        let w = run(&bytes);
        assert_eq!(w.out, vec![0x55]);
        assert_eq!(w.text, "K");
    }

    #[test]
    fn rtty_tijd() {
        let (_, total) = rtty_times("RYRY");
        assert_eq!(total, 660);
    }

    #[test]
    fn timing_paris() {
        // "PARIS " = 50 eenheden; op 20 wpm 60 ms per eenheid = 3 s
        let (_, total) = char_times("PARIS ", 20);
        assert_eq!(total, 3000);
    }
}

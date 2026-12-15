//! MIDI-seinsleutel en iambic-keyer.
//!
//! MIDI-noten (handsleutel, paddle punt, paddle streep) komen rechtstreeks uit
//! de MIDI-thread hier binnen, zonder omweg via de interface. De keyer draait
//! in een eigen thread met millisecondentiming en seint via de TCI-server van
//! de engine (`keyer:0,true,<ms>;`), die het zenden/ontvangen zelf regelt.
//! Een eigen meeluistertoon (cpal) geeft directe terugkoppeling, want de toon
//! van de engine komt pas na de audiovertraging.

use serde::{Deserialize, Serialize};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum Iambic {
    A,
    #[default]
    B,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyerConfig {
    pub wpm: u32,
    /// 50 = standaard (punt = pauze)
    pub weight: u32,
    pub paddle_reverse: bool,
    pub iambic: Iambic,
    pub sidetone: bool,
    pub sidetone_hz: u32,
    /// 0–100
    pub sidetone_volume: u32,
    /// poort van de TCI-server van de engine; 0 = TCI staat uit
    pub tci_port: u16,
}

impl Default for KeyerConfig {
    fn default() -> Self {
        KeyerConfig { wpm: 20, weight: 50, paddle_reverse: false, iambic: Iambic::B, sidetone: true, sidetone_hz: 600, sidetone_volume: 40, tci_port: 0 }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Input {
    Straight(bool),
    Dot(bool),
    Dash(bool),
}

enum Cmd {
    Input(Input),
    Config(KeyerConfig),
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    pub connected: bool,
    pub error: Option<String>,
    pub elements: u64,
}

pub struct CwKey {
    tx: Mutex<Sender<Cmd>>,
    status: Arc<Mutex<KeyStatus>>,
}

impl CwKey {
    pub fn start(app: AppHandle) -> CwKey {
        let (tx, rx) = channel();
        let status = Arc::new(Mutex::new(KeyStatus::default()));
        let st = status.clone();
        std::thread::Builder::new().name("CW-keyer".into()).spawn(move || run(rx, st, app)).ok();
        CwKey { tx: Mutex::new(tx), status }
    }
    pub fn input(&self, i: Input) {
        let _ = self.tx.lock().unwrap().send(Cmd::Input(i));
    }
    pub fn configure(&self, c: KeyerConfig) {
        let _ = self.tx.lock().unwrap().send(Cmd::Config(c));
    }
    pub fn status(&self) -> KeyStatus {
        self.status.lock().unwrap().clone()
    }
}

// ── Uitgang: TCI naar de engine ──────────────────────────────────────────

trait KeyOut {
    /// sleutel neer; `ms` = vaste duur (element), None = tot `up()` (handsleutel)
    fn down(&mut self, ms: Option<u32>) -> Result<(), String>;
    fn up(&mut self) -> Result<(), String>;
}

struct Tci {
    port: u16,
    ws: Option<tungstenite::WebSocket<TcpStream>>,
}

impl Tci {
    fn conn(&mut self) -> Result<&mut tungstenite::WebSocket<TcpStream>, String> {
        if self.port == 0 {
            return Err(tr!("TCI staat uit (Instellingen → Koppelingen)", "TCI is off (Settings → Links)", "TCI ist aus (Einstellungen → Verbindungen)"));
        }
        if self.ws.is_none() {
            let st = TcpStream::connect_timeout(&([127, 0, 0, 1], self.port).into(), Duration::from_millis(500))
                .map_err(|e| tr!("TCI-server niet bereikbaar op poort {}: {e}", "TCI server not reachable on port {}: {e}", "TCI-Server auf Port {} nicht erreichbar: {e}"; self.port))?;
            let _ = st.set_nodelay(true);
            let (ws, _) = tungstenite::client(format!("ws://127.0.0.1:{}/", self.port), st).map_err(|e| format!("TCI: {e}"))?;
            let _ = ws.get_ref().set_read_timeout(Some(Duration::from_millis(1)));
            self.ws = Some(ws);
        }
        Ok(self.ws.as_mut().unwrap())
    }
    fn send(&mut self, text: String) -> Result<(), String> {
        let r = self.conn().and_then(|ws| ws.send(tungstenite::Message::Text(text.into())).map_err(|e| e.to_string()));
        if r.is_err() {
            self.ws = None;
        }
        r
    }
    /// berichten van de server weglezen (de server stuurt status na het verbinden)
    fn drain(&mut self) {
        if let Some(ws) = self.ws.as_mut() {
            for _ in 0..64 {
                match ws.read() {
                    Ok(_) => {}
                    Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => break,
                    Err(_) => {
                        self.ws = None;
                        break;
                    }
                }
            }
        }
    }
}

impl KeyOut for Tci {
    fn down(&mut self, ms: Option<u32>) -> Result<(), String> {
        // handsleutel: veiligheidsgrens van 10 s als het loslaten ooit wegvalt
        self.send(format!("keyer:0,true,{};", ms.unwrap_or(10_000)))
    }
    fn up(&mut self) -> Result<(), String> {
        self.send("keyer:0,false;".into())
    }
}

// ── Meeluistertoon ───────────────────────────────────────────────────────

struct Sidetone {
    key: Arc<AtomicBool>,
    hz: Arc<AtomicU32>,
    vol: Arc<AtomicU32>,
    alive: Option<Sender<()>>,
}

impl Sidetone {
    fn new() -> Sidetone {
        Sidetone { key: Arc::new(AtomicBool::new(false)), hz: Arc::new(AtomicU32::new(600)), vol: Arc::new(AtomicU32::new(40)), alive: None }
    }
    fn apply(&mut self, c: &KeyerConfig) {
        self.hz.store(c.sidetone_hz.clamp(200, 1500), Ordering::Relaxed);
        self.vol.store(c.sidetone_volume.min(100), Ordering::Relaxed);
        if !c.sidetone {
            self.alive = None; // stream-thread stopt
            self.key.store(false, Ordering::Relaxed);
        }
    }
    /// De uitgang pas openen bij de eerste keer seinen (niet bij het starten van de app).
    fn ensure(&mut self, enabled: bool) {
        if !enabled || self.alive.is_some() {
            return;
        }
        let (tx, rx) = channel::<()>();
        let (key, hz, vol) = (self.key.clone(), self.hz.clone(), self.vol.clone());
        std::thread::Builder::new()
            .name("CW-meeluisteren".into())
            .spawn(move || {
                let _stream = match open_tone(key, hz, vol) {
                    Ok(s) => s,
                    Err(e) => {
                        eprintln!("meeluistertoon: {e}");
                        return;
                    }
                };
                // blijft open tot de Sender wegvalt
                while let Err(RecvTimeoutError::Timeout) = rx.recv_timeout(Duration::from_secs(3600)) {}
            })
            .ok();
        self.alive = Some(tx);
    }
    fn set(&self, on: bool) {
        self.key.store(on, Ordering::Relaxed);
    }
}

fn open_tone(key: Arc<AtomicBool>, hz: Arc<AtomicU32>, vol: Arc<AtomicU32>) -> Result<cpal::Stream, String> {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    let host = cpal::default_host();
    let dev = host.default_output_device().ok_or_else(|| tr!("geen geluidsuitgang", "no audio output", "kein Audioausgang"))?;
    let sup = dev.default_output_config().map_err(|e| e.to_string())?;
    let rate = sup.sample_rate().0 as f32;
    let ch = sup.channels() as usize;
    let format = sup.sample_format();
    let mut config: cpal::StreamConfig = sup.into();
    // kleine buffer = weinig vertraging (als het apparaat dat toestaat)
    config.buffer_size = cpal::BufferSize::Default;
    let mut phase = 0f32;
    let mut env = 0f32;
    let ramp = 1.0 / (0.004 * rate); // 4 ms flank, geen klikken
    let mut next = move || {
        let target = if key.load(Ordering::Relaxed) { 1.0 } else { 0.0 };
        env = if env < target { (env + ramp).min(1.0) } else { (env - ramp).max(0.0) };
        if env == 0.0 {
            phase = 0.0;
            return 0.0;
        }
        phase += std::f32::consts::TAU * hz.load(Ordering::Relaxed) as f32 / rate;
        if phase > std::f32::consts::TAU {
            phase -= std::f32::consts::TAU;
        }
        let v = vol.load(Ordering::Relaxed) as f32 / 100.0;
        phase.sin() * env * v * v * 0.8
    };
    let err = |e| eprintln!("meeluistertoon: {e}");
    let stream = match format {
        cpal::SampleFormat::F32 => dev.build_output_stream(
            &config,
            move |d: &mut [f32], _| {
                for f in d.chunks_mut(ch) {
                    f.fill(next());
                }
            },
            err,
            None,
        ),
        cpal::SampleFormat::I16 => dev.build_output_stream(
            &config,
            move |d: &mut [i16], _| {
                for f in d.chunks_mut(ch) {
                    f.fill((next() * 32767.0) as i16);
                }
            },
            err,
            None,
        ),
        other => return Err(tr!("niet ondersteund formaat {other:?}", "unsupported format {other:?}", "nicht unterstütztes Format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(stream)
}

// ── De keyer ─────────────────────────────────────────────────────────────

#[derive(Clone, Copy, PartialEq, Debug)]
enum El {
    Dot,
    Dash,
}

/// Iambic-keyer als toestandsmachine; los van tijd en uitgang, zodat hij te testen is.
#[derive(Default)]
struct Paddles {
    dot: bool,
    dash: bool,
    dot_mem: bool,
    dash_mem: bool,
    last: Option<El>,
}

impl Paddles {
    fn press(&mut self, el: El, down: bool, sending: Option<El>) {
        match el {
            El::Dot => self.dot = down,
            El::Dash => self.dash = down,
        }
        // geheugen: indrukken van de andere paddle tijdens een element
        if down && sending.is_some_and(|s| s != el) {
            match el {
                El::Dot => self.dot_mem = true,
                El::Dash => self.dash_mem = true,
            }
        }
    }
    /// Vlak na een element (incl. pauze): welk element volgt?
    fn next(&mut self, mode: Iambic) -> Option<El> {
        let (dot, dash) = match mode {
            // B: ook het geheugen van een kneep die al losgelaten is
            Iambic::B => (self.dot || self.dot_mem, self.dash || self.dash_mem),
            // A: na het loslaten van alles stopt de keyer (geen extra element),
            // maar een tik op de andere paddle tijdens het seinen telt wel
            Iambic::A if !self.dot && !self.dash => (false, false),
            Iambic::A => (self.dot || self.dot_mem, self.dash || self.dash_mem),
        };
        self.dot_mem = false;
        self.dash_mem = false;
        let el = match (dot, dash) {
            (true, true) => Some(if self.last == Some(El::Dot) { El::Dash } else { El::Dot }),
            (true, false) => Some(El::Dot),
            (false, true) => Some(El::Dash),
            _ => None,
        };
        self.last = el;
        el
    }
}

/// (sleutel neer, pauze erna) in ms
fn timing(el: El, c: &KeyerConfig) -> (u32, u32) {
    let unit = 1200.0 / c.wpm.clamp(5, 60) as f32;
    let shift = (c.weight.clamp(25, 75) as f32 - 50.0) / 50.0 * unit;
    let len = if el == El::Dot { unit } else { 3.0 * unit };
    ((len + shift).round().max(1.0) as u32, (unit - shift).round().max(1.0) as u32)
}

fn run(rx: Receiver<Cmd>, status: Arc<Mutex<KeyStatus>>, app: AppHandle) {
    let mut cfg = KeyerConfig::default();
    let mut out = Tci { port: 0, ws: None };
    let mut tone = Sidetone::new();
    let mut pad = Paddles::default();
    // lopend element: (welk, sleutel op om, element klaar om)
    let mut cur: Option<(El, Instant, Instant)> = None;
    let mut straight = false;
    let mut last_err: Option<String> = None;
    let mut idle_since = Instant::now();

    let report = |r: Result<(), String>, last_err: &mut Option<String>, status: &Arc<Mutex<KeyStatus>>, counted: bool| {
        let mut s = status.lock().unwrap();
        match r {
            Ok(()) => {
                s.connected = true;
                s.error = None;
                if counted {
                    s.elements += 1;
                }
                if last_err.take().is_some() {
                    let _ = app.emit("cwkey-status", ());
                }
            }
            Err(e) => {
                s.connected = false;
                s.error = Some(e.clone());
                if last_err.as_deref() != Some(&e) {
                    let _ = app.emit("cwkey-status", ());
                    *last_err = Some(e);
                }
            }
        }
    };

    loop {
        let now = Instant::now();
        // wachten tot het volgende moment dat er iets moet gebeuren
        let wake = match cur {
            Some((_, up, end)) => if now < up { up } else { end },
            None => now + Duration::from_millis(if out.ws.is_some() { 50 } else { 1000 }),
        };
        let cmd = match rx.recv_timeout(wake.saturating_duration_since(now)) {
            Ok(c) => Some(c),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        match cmd {
            Some(Cmd::Config(c)) => {
                if c.tci_port != out.port {
                    out = Tci { port: c.tci_port, ws: None };
                }
                tone.apply(&c);
                cfg = c;
            }
            Some(Cmd::Input(Input::Straight(d))) => {
                if d == straight {
                    continue;
                }
                straight = d;
                tone.ensure(cfg.sidetone);
                tone.set(d && cfg.sidetone);
                let r = if d { out.down(None) } else { out.up() };
                report(r, &mut last_err, &status, d);
            }
            Some(Cmd::Input(Input::Dot(d))) | Some(Cmd::Input(Input::Dash(d))) => {
                let raw = matches!(cmd, Some(Cmd::Input(Input::Dot(_))));
                let el = if raw != cfg.paddle_reverse { El::Dot } else { El::Dash };
                tone.ensure(cfg.sidetone);
                pad.press(el, d, cur.map(|c| c.0));
            }
            None => {}
        }

        // tijd voor de volgende stap van de keyer?
        let now = Instant::now();
        if let Some((_, up, end)) = cur {
            if now >= up {
                tone.set(false);
            }
            if now >= end {
                cur = None;
            }
        }
        if cur.is_none() && !straight {
            if let Some(el) = pad.next(cfg.iambic) {
                let (down, space) = timing(el, &cfg);
                tone.set(cfg.sidetone);
                let r = out.down(Some(down));
                report(r, &mut last_err, &status, true);
                cur = Some((el, now + Duration::from_millis(down as u64), now + Duration::from_millis((down + space) as u64)));
                idle_since = now;
            }
        }
        if cur.is_none() && !straight {
            out.drain();
            // na een minuut niets: verbinding dicht (de engine ziet dan geen open TCI-client)
            if idle_since.elapsed() > Duration::from_secs(60) {
                out.ws = None;
            }
        } else {
            idle_since = Instant::now();
        }
    }
}

#[tauri::command]
pub fn cwkey_config(k: tauri::State<'_, CwKey>, config: KeyerConfig) {
    k.configure(config);
}

#[tauri::command]
pub fn cwkey_status(k: tauri::State<'_, CwKey>) -> KeyStatus {
    k.status()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seq(p: &mut Paddles, mode: Iambic, n: usize) -> Vec<El> {
        (0..n).filter_map(|_| p.next(mode)).collect()
    }

    #[test]
    fn timing_20wpm() {
        let c = KeyerConfig { wpm: 20, ..Default::default() };
        assert_eq!(timing(El::Dot, &c), (60, 60));
        assert_eq!(timing(El::Dash, &c), (180, 60));
        let zwaar = KeyerConfig { wpm: 20, weight: 60, ..Default::default() };
        assert_eq!(timing(El::Dot, &zwaar), (72, 48));
    }

    #[test]
    fn kneep_wisselt_af() {
        let mut p = Paddles::default();
        p.press(El::Dot, true, None);
        p.press(El::Dash, true, None);
        assert_eq!(seq(&mut p, Iambic::A, 4), vec![El::Dot, El::Dash, El::Dot, El::Dash]);
    }

    #[test]
    fn mode_b_stuurt_nog_een_element() {
        // kneep tijdens een punt, beide losgelaten voordat de punt klaar is
        for (mode, expect) in [(Iambic::A, vec![]), (Iambic::B, vec![El::Dash])] {
            let mut p = Paddles::default();
            p.press(El::Dot, true, None);
            assert_eq!(p.next(mode), Some(El::Dot));
            p.press(El::Dash, true, Some(El::Dot));
            p.press(El::Dot, false, Some(El::Dot));
            p.press(El::Dash, false, Some(El::Dot));
            assert_eq!(seq(&mut p, mode, 3), expect, "{mode:?}");
        }
    }

    #[test]
    fn punt_geheugen_tijdens_streep() {
        let mut p = Paddles::default();
        p.press(El::Dash, true, None);
        assert_eq!(p.next(Iambic::B), Some(El::Dash));
        // even op punt tikken tijdens de streep, streep blijft vast
        p.press(El::Dot, true, Some(El::Dash));
        p.press(El::Dot, false, Some(El::Dash));
        assert_eq!(p.next(Iambic::B), Some(El::Dot));
        assert_eq!(p.next(Iambic::B), Some(El::Dash));
    }

    /// Volledige keten tegen een nep-TCI-server: "PA" op 20 wpm met de paddle.
    #[test]
    fn tci_berichten() {
        use std::net::TcpListener;
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let got = Arc::new(Mutex::new(Vec::<(String, Instant)>::new()));
        let g2 = got.clone();
        std::thread::spawn(move || {
            let (s, _) = l.accept().unwrap();
            let mut ws = tungstenite::accept(s).unwrap();
            while let Ok(m) = ws.read() {
                if let tungstenite::Message::Text(t) = m {
                    g2.lock().unwrap().push((t.to_string(), Instant::now()));
                }
            }
        });
        let mut out = Tci { port, ws: None };
        let c = KeyerConfig { wpm: 20, tci_port: port, ..Default::default() };
        let mut p = Paddles::default();
        p.press(El::Dot, true, None);
        let t0 = Instant::now();
        for _ in 0..3 {
            let el = p.next(Iambic::B).unwrap();
            let (d, s) = timing(el, &c);
            out.down(Some(d)).unwrap();
            std::thread::sleep(Duration::from_millis((d + s) as u64));
        }
        out.up().unwrap();
        std::thread::sleep(Duration::from_millis(100));
        let g = got.lock().unwrap();
        let texts: Vec<&str> = g.iter().map(|x| x.0.as_str()).collect();
        assert_eq!(texts, vec!["keyer:0,true,60;", "keyer:0,true,60;", "keyer:0,true,60;", "keyer:0,false;"]);
        let gap = g[1].1.duration_since(g[0].1).as_millis();
        assert!((115..=140).contains(&gap), "gap {gap}");
        assert!(g[0].1.duration_since(t0).as_millis() < 20);
    }
}

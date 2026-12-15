//! MIDI voor BoltStation, naar het voorbeeld van BoltCatControl:
//! - een knop op de controller koppelen aan een actie door hem aan te wijzen (leren)
//! - knop, eindeloze encoder of draaiknop/schuif (absoluut 0–127)
//! - instellingen in <data>/midi.json
//!
//! Rust leest de controller, leert en decodeert; het TRX-venster voert de acties uit
//! (event "midi-action"). PTT-veiligheid zit hier: valt de controller weg of sluit de
//! app terwijl er via MIDI gezonden kan worden, dan gaan MOX en TUNE direct uit.

pub mod encoder;
pub mod input;
pub mod message;

use encoder::{infer, looks_absolute, EncoderSettings};
use message::{MidiKind, MidiMessage};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::engine::data_dir;

// ── Instellingen ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ControlType {
    /// Knop/toets: Note On, of CC ≥ 64
    #[default]
    Button,
    /// Eindeloze draaiknop (relatief)
    Encoder,
    /// Draaiknop of schuif met aanslag (absoluut 0–127)
    Knob,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MidiControl {
    /// "controlChange" of "noteOn" (noot aan/uit horen bij dezelfde knop)
    pub kind: MidiKind,
    pub channel: u8,
    pub number: u8,
    #[serde(rename = "type", default)]
    pub control_type: ControlType,
}

impl MidiControl {
    fn from_message(m: &MidiMessage, t: ControlType) -> Self {
        let kind = if m.kind == MidiKind::ControlChange { MidiKind::ControlChange } else { MidiKind::NoteOn };
        MidiControl { kind, channel: m.channel, number: m.number, control_type: t }
    }

    fn matches(&self, m: &MidiMessage) -> bool {
        m.channel == self.channel
            && m.number == self.number
            && if self.kind == MidiKind::ControlChange {
                m.kind == MidiKind::ControlChange
            } else {
                matches!(m.kind, MidiKind::NoteOn | MidiKind::NoteOff)
            }
    }

    fn same_address(&self, o: &MidiControl) -> bool {
        self.kind == o.kind && self.channel == o.channel && self.number == o.number
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MidiBinding {
    /// actie-id, bijv. "vfo", "ptt", "band.40", "af"
    pub action: String,
    pub control: MidiControl,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub encoder: Option<EncoderSettings>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum PttMode {
    /// zenden zolang de knop ingedrukt is
    #[default]
    Hold,
    /// druk = zenden, nog eens = ontvangen
    Toggle,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MidiConfig {
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub device: Option<String>,
    #[serde(default)]
    pub ptt_mode: PttMode,
    #[serde(default)]
    pub bindings: Vec<MidiBinding>,
}

fn yes() -> bool {
    true
}

impl Default for MidiConfig {
    fn default() -> Self {
        MidiConfig { enabled: true, device: None, ptt_mode: PttMode::Hold, bindings: vec![] }
    }
}

impl MidiConfig {
    /// Een knop doet maar één ding: oude koppeling van deze actie én van deze knop weg.
    fn set_binding(&mut self, b: MidiBinding) {
        self.bindings.retain(|x| x.action != b.action && !x.control.same_address(&b.control));
        self.bindings.push(b);
    }
}

fn config_path() -> std::path::PathBuf {
    data_dir().join("midi.json")
}

fn load_config() -> MidiConfig {
    std::fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_config(c: &MidiConfig) {
    if let Ok(json) = serde_json::to_vec_pretty(c) {
        let _ = std::fs::write(config_path(), json);
    }
}

// ── Events naar de interface ─────────────────────────────────────────────

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ActionEvent {
    pub action: String,
    /// "press" | "release" | "turn" | "value"; voor PTT: "on" | "off" | "toggle"
    pub event: &'static str,
    /// bij "turn": aantal stappen (+ = rechtsom/omhoog)
    pub steps: i32,
    /// bij "value": stand van de knop/schuif 0–127
    pub value: u8,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LearnEvent {
    /// "progress" | "done" | "failed"
    pub state: &'static str,
    pub action: String,
    pub message: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MidiStatus {
    pub open: Option<String>,
    pub error: Option<String>,
    pub learning: Option<String>,
}

// ── Leren ────────────────────────────────────────────────────────────────

#[derive(PartialEq)]
enum Phase {
    Button,
    TurnRight,
    TurnLeft,
}

struct Learn {
    action: String,
    phase: Phase,
    control: Option<MidiControl>,
    right: Vec<u8>,
    left: Vec<u8>,
    started: Instant,
    last_msg: Option<Instant>,
}

// ── Toestand ─────────────────────────────────────────────────────────────

struct Inner {
    app: AppHandle,
    config: MidiConfig,
    input: Option<input::MidiInputHandle>,
    error: Option<String>,
    learn: Option<Learn>,
    knob_last: HashMap<(u8, u8), u8>,
    /// er is via MIDI gezonden (PTT/MOX/TUNE) sinds de laatste veiligheidsuitschakeling
    tx_touched: bool,
    last_reopen: Instant,
}

pub struct Midi(Arc<Mutex<Inner>>);

impl Midi {
    pub fn start(app: AppHandle) -> Midi {
        let inner = Arc::new(Mutex::new(Inner {
            app,
            config: load_config(),
            input: None,
            error: None,
            learn: None,
            knob_last: HashMap::new(),
            tx_touched: false,
            last_reopen: Instant::now() - Duration::from_secs(60),
        }));
        reopen(&inner);
        // Wachter: leren (stilte = volgende fase), apparaat weg, apparaat terug.
        let weak = Arc::downgrade(&inner);
        std::thread::Builder::new()
            .name("MIDI wachter".into())
            .spawn(move || watchdog(weak))
            .ok();
        Midi(inner)
    }

    pub fn devices() -> Vec<String> {
        input::list()
    }

    pub fn config(&self) -> MidiConfig {
        self.0.lock().unwrap().config.clone()
    }

    pub fn set_config(&self, c: MidiConfig) -> MidiStatus {
        let old = {
            let mut g = self.0.lock().unwrap();
            let device_changed = g.config.device != c.device || g.config.enabled != c.enabled;
            g.config = c;
            save_config(&g.config);
            if device_changed {
                safety_off(&mut g);
                g.input.take()
            } else {
                None
            }
        };
        drop(old); // buiten de lock sluiten (zie reopen)
        reopen(&self.0);
        // andere vensters (o.a. TRX) hun kopie laten verversen
        let _ = self.0.lock().unwrap().app.emit("midi-config", ());
        self.status()
    }

    pub fn status(&self) -> MidiStatus {
        let g = self.0.lock().unwrap();
        MidiStatus {
            open: g.input.as_ref().map(|i| i.name.clone()),
            error: g.error.clone(),
            learning: g.learn.as_ref().map(|l| l.action.clone()),
        }
    }

    /// Leren starten. `turn` = draaiknop/schuif (rechtsom, dan linksom), anders knop.
    pub fn learn(&self, action: String, turn: bool) {
        let mut g = self.0.lock().unwrap();
        if g.input.is_none() {
            let _ = g.app.emit("midi-learn", LearnEvent {
                state: "failed",
                action,
                message: tr!("Kies eerst een MIDI-apparaat.", "Choose a MIDI device first.", "Zuerst ein MIDI-Gerät wählen."),
            });
            return;
        }
        let prompt = if turn {
            tr!("Draai de knop een paar klikjes RECHTSOM…", "Turn the knob a few clicks CLOCKWISE…", "Knopf ein paar Rasten RECHTS herum drehen…")
        } else {
            tr!("Druk op de knop van je controller…", "Press the button on your controller…", "Taste am Controller drücken…")
        };
        g.learn = Some(Learn {
            action: action.clone(),
            phase: if turn { Phase::TurnRight } else { Phase::Button },
            control: None,
            right: vec![],
            left: vec![],
            started: Instant::now(),
            last_msg: None,
        });
        let _ = g.app.emit("midi-learn", LearnEvent { state: "progress", action, message: prompt.into() });
    }

    pub fn cancel_learn(&self) {
        self.0.lock().unwrap().learn = None;
    }

    /// Bij afsluiten: niet zenden blijven.
    pub fn shutdown(&self) {
        let old = {
            let mut g = self.0.lock().unwrap();
            safety_off(&mut g);
            g.input.take()
        };
        drop(old);
    }
}

/// MOX en TUNE uit als er via MIDI gezonden kan zijn. Direct naar de engine,
/// los van de interface (die is misschien al weg).
fn safety_off(g: &mut Inner) {
    if !g.tx_touched {
        return;
    }
    g.tx_touched = false;
    if let Some(state) = g.app.try_state::<crate::EngineState>() {
        let port = state.0.lock().unwrap().port();
        let _ = crate::engine::http_post_json(port, "/api/tx/mox", r#"{"on":false}"#);
        let _ = crate::engine::http_post_json(port, "/api/tx/tun", r#"{"on":false}"#);
    }
    let _ = g.app.emit("midi-safety", tr!("MOX/TUNE uit: MIDI-apparaat weg of app gesloten", "MOX/TUNE off: MIDI device gone or app closed", "MOX/TUNE aus: MIDI-Gerät weg oder App geschlossen"));
}

/// Een MIDI-ingang wordt altijd BUITEN de lock gesloten: op Windows wacht sluiten
/// tot een lopende callback klaar is, en die callback wacht op deze lock.
fn reopen(inner: &Arc<Mutex<Inner>>) {
    let (name, old) = {
        let mut g = inner.lock().unwrap();
        g.last_reopen = Instant::now();
        let want = if g.config.enabled { g.config.device.clone() } else { None };
        match want {
            None => {
                g.error = None;
                (None, g.input.take())
            }
            Some(n) if g.input.as_ref().map(|i| i.name == n).unwrap_or(false) => return,
            Some(n) => (Some(n), g.input.take()),
        }
    };
    drop(old);
    let Some(name) = name else {
        let _ = inner.lock().unwrap().app.emit("midi-status", ());
        return;
    };
    let weak_msg: Weak<Mutex<Inner>> = Arc::downgrade(inner);
    let weak_lost: Weak<Mutex<Inner>> = Arc::downgrade(inner);
    let result = input::open(
        &name,
        Box::new(move |m| {
            if let Some(i) = weak_msg.upgrade() {
                on_message(&i, m);
            }
        }),
        Box::new(move || {
            if let Some(i) = weak_lost.upgrade() {
                lost(&i);
            }
        }),
    );
    let mut g = inner.lock().unwrap();
    match result {
        Ok(h) => {
            g.input = Some(h);
            g.error = None;
        }
        Err(e) => g.error = Some(e),
    }
    let _ = g.app.emit("midi-status", ());
}

fn lost(inner: &Arc<Mutex<Inner>>) {
    let old = {
        let mut g = inner.lock().unwrap();
        safety_off(&mut g);
        g.error = Some(tr!("MIDI-apparaat losgekoppeld", "MIDI device disconnected", "MIDI-Gerät getrennt"));
        let _ = g.app.emit("midi-status", ());
        g.input.take()
    };
    drop(old);
}

fn watchdog(weak: Weak<Mutex<Inner>>) {
    let mut last_check = Instant::now();
    loop {
        std::thread::sleep(Duration::from_millis(200));
        let Some(inner) = weak.upgrade() else { return };
        learn_tick(&inner);
        if last_check.elapsed() >= Duration::from_secs(2) {
            last_check = Instant::now();
            let (open, want, since) = {
                let g = inner.lock().unwrap();
                (
                    g.input.as_ref().map(|i| i.name.clone()),
                    if g.config.enabled { g.config.device.clone() } else { None },
                    g.last_reopen.elapsed(),
                )
            };
            let present = input::list();
            match (open, want) {
                // open, maar niet meer in de lijst (Windows meldt losmaken niet zelf)
                (Some(name), _) if !present.contains(&name) => lost(&inner),
                // gewenst maar niet open: opnieuw proberen als het apparaat er (weer) is
                (None, Some(name)) if present.contains(&name) && since > Duration::from_secs(3) => reopen(&inner),
                _ => {}
            }
        }
    }
}

fn on_message(inner: &Arc<Mutex<Inner>>, m: MidiMessage) {
    let mut g = inner.lock().unwrap();
    let _ = g.app.emit("midi-message", m);

    if g.learn.is_some() {
        learn_message(&mut g, &m);
        return;
    }

    let Some(b) = g.config.bindings.iter().find(|b| b.control.matches(&m)).cloned() else { return };

    // Seinsleutel: direct naar de keyer, niet via de interface (snelheid)
    if matches!(b.action.as_str(), "cw.key" | "cw.dot" | "cw.dash") {
        let down = if m.kind == MidiKind::ControlChange { m.value >= 64 } else { m.is_press() };
        if let Some(k) = g.app.try_state::<crate::cwkey::CwKey>() {
            k.input(match b.action.as_str() {
                "cw.key" => crate::cwkey::Input::Straight(down),
                "cw.dot" => crate::cwkey::Input::Dot(down),
                _ => crate::cwkey::Input::Dash(down),
            });
        }
        return;
    }
    let ev = match b.control.control_type {
        ControlType::Encoder if m.kind == MidiKind::ControlChange => {
            let steps = b.encoder.unwrap_or_default().decode(m.value).clamp(-10, 10);
            if steps == 0 {
                return;
            }
            ActionEvent { action: b.action.clone(), event: "turn", steps, value: m.value }
        }
        ControlType::Knob if m.kind == MidiKind::ControlChange => {
            let key = (m.channel, m.number);
            let delta = g.knob_last.get(&key).map(|&l| m.value as i32 - l as i32).unwrap_or(0);
            g.knob_last.insert(key, m.value);
            let delta = if b.encoder.map(|e| e.invert).unwrap_or(false) { -delta } else { delta };
            ActionEvent { action: b.action.clone(), event: "value", steps: delta, value: m.value }
        }
        _ => {
            let event = if m.is_press() {
                "press"
            } else if m.is_release() {
                "release"
            } else {
                return;
            };
            if event == "press" && matches!(b.action.as_str(), "ptt" | "mox" | "tune") {
                g.tx_touched = true;
            }
            // PTT: de modus hier toepassen, met de actuele instelling. De interface
            // krijgt alleen nog "on", "off" of "toggle".
            let event = if b.action == "ptt" {
                match (g.config.ptt_mode, event) {
                    (PttMode::Hold, "press") => "on",
                    (PttMode::Hold, _) => "off",
                    (PttMode::Toggle, "press") => "toggle",
                    (PttMode::Toggle, _) => return, // loslaten doet niets
                }
            } else {
                event
            };
            ActionEvent { action: b.action.clone(), event, steps: 0, value: m.value }
        }
    };
    let _ = g.app.emit("midi-action", ev);
}

fn learn_message(g: &mut Inner, m: &MidiMessage) {
    let Some(l) = g.learn.as_mut() else { return };
    match l.phase {
        Phase::Button if m.is_press() => {
            let b = MidiBinding {
                action: l.action.clone(),
                control: MidiControl::from_message(m, ControlType::Button),
                encoder: None,
            };
            finish(g, Some(b), None);
        }
        Phase::TurnRight | Phase::TurnLeft if m.kind == MidiKind::ControlChange => {
            let c = *l.control.get_or_insert(MidiControl::from_message(m, ControlType::Encoder));
            if !c.matches(m) {
                return; // andere knop: negeren
            }
            let right = l.phase == Phase::TurnRight;
            if right { l.right.push(m.value) } else { l.left.push(m.value) }
            l.last_msg = Some(Instant::now());
            let list = if right { &l.right } else { &l.left };
            let shown: Vec<String> = list.iter().rev().take(12).rev().map(|v| v.to_string()).collect();
            let msg = format!("{}: {}", if right { tr!("Rechtsom", "Clockwise", "Rechts herum") } else { tr!("Linksom", "Counter-clockwise", "Links herum") }, shown.join(" "));
            let action = l.action.clone();
            let _ = g.app.emit("midi-learn", LearnEvent { state: "progress", action, message: msg });
        }
        _ => {}
    }
}

fn learn_tick(inner: &Arc<Mutex<Inner>>) {
    let mut g = inner.lock().unwrap();
    let Some(l) = g.learn.as_mut() else { return };
    if l.started.elapsed() > Duration::from_secs(20) {
        let msg = if l.phase == Phase::Button { tr!("Geen knop ontvangen.", "No button received.", "Keine Taste empfangen.") } else { tr!("Te weinig ontvangen van de knop.", "Too little received from the knob.", "Zu wenig vom Knopf empfangen.") };
        finish(&mut g, None, Some(msg.into()));
        return;
    }
    let quiet = l.last_msg.map(|t| t.elapsed() > Duration::from_millis(700)).unwrap_or(false);
    if !quiet {
        return;
    }
    if l.phase == Phase::TurnRight && l.right.len() >= 3 {
        l.phase = Phase::TurnLeft;
        l.last_msg = None;
        let action = l.action.clone();
        let _ = g.app.emit("midi-learn", LearnEvent {
            state: "progress",
            action,
            message: tr!("Goed. Draai nu een paar klikjes LINKSOM…", "Good. Now turn a few clicks COUNTER-CLOCKWISE…", "Gut. Jetzt ein paar Rasten LINKS herum drehen…"),
        });
    } else if l.phase == Phase::TurnLeft && l.left.len() >= 3 {
        let (action, control, right, left) = (l.action.clone(), l.control.unwrap(), l.right.clone(), l.left.clone());
        match infer(&right, &left) {
            Ok(enc) => {
                let b = MidiBinding {
                    action,
                    control: MidiControl { control_type: ControlType::Encoder, ..control },
                    encoder: Some(enc),
                };
                finish(&mut g, Some(b), None);
            }
            Err(why) if looks_absolute(&right, &left) => {
                let _ = why;
                let invert = right.len() > 1 && right[right.len() - 1] < right[0];
                let b = MidiBinding {
                    action,
                    control: MidiControl { control_type: ControlType::Knob, ..control },
                    encoder: Some(EncoderSettings { invert, ..Default::default() }),
                };
                finish(&mut g, Some(b), None);
            }
            Err(why) => finish(&mut g, None, Some(why)),
        }
    }
}

fn finish(g: &mut Inner, binding: Option<MidiBinding>, failure: Option<String>) {
    let Some(l) = g.learn.take() else { return };
    match binding {
        Some(b) => {
            let what = match b.control.control_type {
                ControlType::Button => "knop",
                ControlType::Encoder => "encoder",
                ControlType::Knob => "draaiknop/schuif",
            };
            let addr = if b.control.kind == MidiKind::ControlChange { "CC" } else { "Noot" };
            let message = format!("Gekoppeld: {addr} {} · kanaal {} · {what}", b.control.number, b.control.channel);
            g.config.set_binding(b);
            save_config(&g.config);
            let _ = g.app.emit("midi-learn", LearnEvent { state: "done", action: l.action, message });
            let _ = g.app.emit("midi-config", ());
        }
        None => {
            let message = failure.unwrap_or_else(|| tr!("Leren mislukt.", "Learning failed.", "Anlernen fehlgeschlagen."));
            let _ = g.app.emit("midi-learn", LearnEvent { state: "failed", action: l.action, message });
        }
    }
}

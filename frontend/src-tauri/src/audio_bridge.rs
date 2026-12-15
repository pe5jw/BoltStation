//! Extra audio in/uit, bijvoorbeeld via VB-Cable naar WSJT-X, fldigi, JTDX, …
//!
//! - Extra uit: de ontvangen audio (RX) van de engine gaat ook naar een tweede
//!   uitvoerapparaat. Je gewone luidspreker blijft gewoon spelen.
//! - Extra in: audio van een tweede invoerapparaat gaat naar de zender, alleen
//!   zolang daar geluid op staat (boven de drempel). Zo blijft je gewone
//!   microfoon werken voor spraak.
//!
//! Werkt via de eigen WebSocket van de engine op 127.0.0.1 (zelfde pad als de
//! browser-microfoon). Instellingen in `<data>/audio-bridge.json`.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const RATE: u32 = 48000;
const BLOCK: usize = 960;

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct BridgeConfig {
    pub out_enabled: bool,
    pub out_device: String,
    /// extra versterking op de uitgang in dB
    pub out_gain_db: f32,
    pub in_enabled: bool,
    pub in_device: String,
    /// drempel in dBFS waarboven de invoer naar de zender gaat
    pub in_threshold_db: f32,
    /// versterking op de invoer in dB
    pub in_gain_db: f32,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BridgeStatus {
    connected: bool,
    out_running: bool,
    in_running: bool,
    /// piekniveau (0…1) sinds de vorige statusvraag
    out_level: f32,
    in_level: f32,
    /// invoer wordt nu naar de zender gestuurd
    in_active: bool,
    error: Option<String>,
}

struct Shared {
    stop: AtomicBool,
    out_level: AtomicU32,
    in_level: AtomicU32,
    in_active: AtomicBool,
    /// zender staat aan (MoxState van de engine)
    mox: AtomicBool,
    connected: AtomicBool,
    out_running: AtomicBool,
    in_running: AtomicBool,
    error: Mutex<Option<String>>,
}

static CURRENT: Mutex<Option<Arc<Shared>>> = Mutex::new(None);
static GEN: AtomicU64 = AtomicU64::new(0);

fn cfg_path() -> std::path::PathBuf {
    crate::engine::data_dir().join("audio-bridge.json")
}

fn load_cfg() -> BridgeConfig {
    std::fs::read_to_string(cfg_path())
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(BridgeConfig { in_threshold_db: -50.0, ..Default::default() })
}

fn peak_store(a: &AtomicU32, v: f32) {
    let cur = f32::from_bits(a.load(Ordering::Relaxed));
    if v > cur {
        a.store(v.to_bits(), Ordering::Relaxed);
    }
}

fn find(input: bool, name: &str) -> Option<cpal::Device> {
    let host = cpal::default_host();
    let mut devs = if input { host.input_devices().ok()? } else { host.output_devices().ok()? };
    devs.find(|d| d.name().map(|n| n == name).unwrap_or(false))
}

/// Eenvoudige lineaire resampler (voldoende voor spraak en digimodes).
struct Resampler {
    ratio: f64,
    pos: f64,
    last: f32,
}
impl Resampler {
    fn new(from: u32, to: u32) -> Self {
        Resampler { ratio: from as f64 / to as f64, pos: 0.0, last: 0.0 }
    }
    fn run(&mut self, input: &[f32], out: &mut Vec<f32>) {
        if (self.ratio - 1.0).abs() < 1e-9 {
            out.extend_from_slice(input);
            return;
        }
        // pos loopt over [last, input...] met index 0 = last
        while self.pos < input.len() as f64 {
            let i = self.pos.floor() as usize;
            let f = (self.pos - i as f64) as f32;
            let a = if i == 0 { self.last } else { input[i - 1] };
            let b = input[i];
            out.push(a + (b - a) * f);
            self.pos += self.ratio;
        }
        self.pos -= input.len() as f64;
        if let Some(&l) = input.last() {
            self.last = l;
        }
    }
}

#[tauri::command]
pub fn bridge_devices() -> serde_json::Value {
    let host = cpal::default_host();
    let names = |it: Option<Vec<cpal::Device>>| -> Vec<String> {
        it.unwrap_or_default().iter().filter_map(|d| d.name().ok()).collect()
    };
    serde_json::json!({
        "inputs": names(host.input_devices().ok().map(|d| d.collect())),
        "outputs": names(host.output_devices().ok().map(|d| d.collect())),
    })
}

#[tauri::command]
pub fn bridge_get() -> BridgeConfig {
    load_cfg()
}

#[tauri::command]
pub fn bridge_set(app: AppHandle, config: BridgeConfig) -> Result<(), String> {
    std::fs::write(cfg_path(), serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    apply(&app);
    Ok(())
}

#[tauri::command]
pub fn bridge_status() -> BridgeStatus {
    let Some(s) = CURRENT.lock().unwrap().clone() else { return BridgeStatus::default() };
    let error = s.error.lock().unwrap().clone();
    BridgeStatus {
        connected: s.connected.load(Ordering::Relaxed),
        out_running: s.out_running.load(Ordering::Relaxed),
        in_running: s.in_running.load(Ordering::Relaxed),
        out_level: f32::from_bits(s.out_level.swap(0, Ordering::Relaxed)),
        in_level: f32::from_bits(s.in_level.swap(0, Ordering::Relaxed)),
        in_active: s.in_active.load(Ordering::Relaxed),
        error,
    }
}

/// Stoppen en volgens de opgeslagen instellingen opnieuw starten.
pub fn apply(app: &AppHandle) {
    if let Some(old) = CURRENT.lock().unwrap().take() {
        old.stop.store(true, Ordering::SeqCst);
    }
    let cfg = load_cfg();
    if !cfg.out_enabled && !cfg.in_enabled {
        return;
    }
    let shared = Arc::new(Shared {
        stop: AtomicBool::new(false),
        out_level: AtomicU32::new(0),
        in_level: AtomicU32::new(0),
        in_active: AtomicBool::new(false),
        mox: AtomicBool::new(false),
        connected: AtomicBool::new(false),
        out_running: AtomicBool::new(false),
        in_running: AtomicBool::new(false),
        error: Mutex::new(None),
    });
    *CURRENT.lock().unwrap() = Some(shared.clone());
    let gen = GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || run(app, cfg, shared, gen));
}

pub fn shutdown() {
    if let Some(old) = CURRENT.lock().unwrap().take() {
        old.stop.store(true, Ordering::SeqCst);
    }
}

fn set_err(s: &Shared, e: Option<String>) {
    *s.error.lock().unwrap() = e;
}

fn run(app: AppHandle, cfg: BridgeConfig, s: Arc<Shared>, _gen: u64) {
    // ── audio-apparaten (cpal-streams leven in deze thread) ──
    let out_buf: Arc<Mutex<VecDeque<f32>>> = Arc::new(Mutex::new(VecDeque::new()));
    let mut out_rate = RATE;
    let mut _out_stream = None;
    if cfg.out_enabled {
        match start_output(&cfg, out_buf.clone(), s.clone()) {
            Ok((st, rate)) => {
                out_rate = rate;
                _out_stream = Some(st);
                s.out_running.store(true, Ordering::Relaxed);
            }
            Err(e) => set_err(&s, Some(tr!("extra uit: {e}", "extra out: {e}", "Extra aus: {e}"))),
        }
    }
    let (tx_blocks, rx_blocks) = mpsc::sync_channel::<Vec<f32>>(64);
    let mut _in_stream = None;
    if cfg.in_enabled {
        match start_input(&cfg, tx_blocks, s.clone()) {
            Ok(st) => {
                _in_stream = Some(st);
                s.in_running.store(true, Ordering::Relaxed);
            }
            Err(e) => set_err(&s, Some(tr!("extra in: {e}", "extra in: {e}", "Extra ein: {e}"))),
        }
    }
    let out_gain = 10f32.powf(cfg.out_gain_db / 20.0);
    let mut out_rs = Resampler::new(RATE, out_rate);

    // ── verbinding met de engine (opnieuw verbinden als hij herstart) ──
    while !s.stop.load(Ordering::Relaxed) {
        let port = app.state::<crate::EngineState>().0.lock().unwrap().port();
        let ws = TcpStream::connect(("127.0.0.1", port))
            .map_err(|e| e.to_string())
            .and_then(|st| tungstenite::client(format!("ws://127.0.0.1:{port}/ws"), st).map_err(|e| e.to_string()));
        let mut ws = match ws {
            Ok((ws, _)) => ws,
            Err(_) => {
                s.connected.store(false, Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(1500));
                continue;
            }
        };
        let _ = ws.get_mut().set_read_timeout(Some(Duration::from_millis(5)));
        let _ = ws.get_mut().set_nodelay(true);
        s.connected.store(true, Ordering::Relaxed);
        // geen spectrum nodig; wel RX-audio als extra uit aan staat
        let _ = ws.send(tungstenite::Message::Binary(vec![0x22, 0]));
        let _ = ws.send(tungstenite::Message::Binary(vec![0x21, u8::from(cfg.out_enabled)]));

        let mut tmp = Vec::new();
        'conn: while !s.stop.load(Ordering::Relaxed) {
            match ws.read() {
                Ok(tungstenite::Message::Binary(b)) => {
                    if b.len() >= 3 && b[0] == 0x1C {
                        s.mox.store(b[1] != 0 || b[2] != 0, Ordering::Relaxed);
                    }
                    // AudioPcm: 16 header + rxId, ch, rate u32, count u16, f32le
                    if b.len() >= 24 && b[0] == 0x02 && b[16] == 0 && cfg.out_enabled {
                        let ch = b[17].max(1) as usize;
                        let n = u16::from_le_bytes([b[22], b[23]]) as usize;
                        if b.len() >= 24 + n * ch * 4 {
                            let mono: Vec<f32> = (0..n)
                                .map(|i| {
                                    let o = 24 + i * ch * 4;
                                    f32::from_le_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]]) * out_gain
                                })
                                .collect();
                            tmp.clear();
                            out_rs.run(&mono, &mut tmp);
                            let mut q = out_buf.lock().unwrap();
                            q.extend(tmp.iter().copied());
                            // niet meer dan ~0,4 s achterstand
                            let max = out_rate as usize * 2 / 5;
                            if q.len() > max {
                                let drop = q.len() - out_rate as usize / 10;
                                q.drain(..drop);
                            }
                        }
                    }
                }
                Ok(tungstenite::Message::Close(_)) => break 'conn,
                Ok(_) => {}
                Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                Err(_) => break 'conn,
            }
            // invoerblokken naar de zender
            while let Ok(block) = rx_blocks.try_recv() {
                let mut msg = Vec::with_capacity(1 + BLOCK * 4);
                msg.push(0x20);
                for v in &block {
                    msg.extend_from_slice(&v.to_le_bytes());
                }
                if ws.send(tungstenite::Message::Binary(msg)).is_err() {
                    break 'conn;
                }
            }
        }
        s.connected.store(false, Ordering::Relaxed);
        let _ = ws.close(None);
    }
}

type OutStream = (cpal::Stream, u32);

fn start_output(cfg: &BridgeConfig, buf: Arc<Mutex<VecDeque<f32>>>, s: Arc<Shared>) -> Result<OutStream, String> {
    let dev = find(false, &cfg.out_device).ok_or_else(|| tr!("apparaat '{}' niet gevonden", "device '{}' not found", "Gerät '{}' nicht gefunden"; cfg.out_device))?;
    let sup = dev.default_output_config().map_err(|e| e.to_string())?;
    let rate = sup.sample_rate().0;
    let ch = sup.channels() as usize;
    let format = sup.sample_format();
    let config: cpal::StreamConfig = sup.into();
    let err = |e| eprintln!("extra uit: {e}");
    let stream = match format {
        cpal::SampleFormat::F32 => dev.build_output_stream(
            &config,
            move |data: &mut [f32], _| {
                let mut q = buf.lock().unwrap();
                let mut peak = 0f32;
                for frame in data.chunks_mut(ch) {
                    let v = q.pop_front().unwrap_or(0.0);
                    peak = peak.max(v.abs());
                    frame.fill(v);
                }
                peak_store(&s.out_level, peak);
            },
            err,
            None,
        ),
        cpal::SampleFormat::I16 => dev.build_output_stream(
            &config,
            move |data: &mut [i16], _| {
                let mut q = buf.lock().unwrap();
                let mut peak = 0f32;
                for frame in data.chunks_mut(ch) {
                    let v = q.pop_front().unwrap_or(0.0).clamp(-1.0, 1.0);
                    peak = peak.max(v.abs());
                    frame.fill((v * 32767.0) as i16);
                }
                peak_store(&s.out_level, peak);
            },
            err,
            None,
        ),
        other => return Err(tr!("niet ondersteund formaat {other:?}", "unsupported format {other:?}", "nicht unterstütztes Format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok((stream, rate))
}

fn start_input(cfg: &BridgeConfig, tx: mpsc::SyncSender<Vec<f32>>, s: Arc<Shared>) -> Result<cpal::Stream, String> {
    let dev = find(true, &cfg.in_device).ok_or_else(|| tr!("apparaat '{}' niet gevonden", "device '{}' not found", "Gerät '{}' nicht gefunden"; cfg.in_device))?;
    let sup = dev.default_input_config().map_err(|e| e.to_string())?;
    let rate = sup.sample_rate().0;
    let ch = sup.channels() as usize;
    let format = sup.sample_format();
    let config: cpal::StreamConfig = sup.into();
    let thr = 10f32.powf(cfg.in_threshold_db / 20.0);
    let gain = 10f32.powf(cfg.in_gain_db / 20.0);
    let mut rs = Resampler::new(rate, RATE);
    let mut acc: Vec<f32> = Vec::with_capacity(BLOCK * 4);
    let mut mono = Vec::new();
    let mut last_loud: Option<Instant> = None;
    let mut on_data = move |data: &mut dyn Iterator<Item = f32>| {
                mono.clear();
                let all: Vec<f32> = data.collect();
                mono.extend(all.chunks(ch).map(|f| f.iter().sum::<f32>() / ch as f32 * gain));
                rs.run(&mono, &mut acc);
                while acc.len() >= BLOCK {
                    let block: Vec<f32> = acc.drain(..BLOCK).collect();
                    let peak = block.iter().fold(0f32, |m, v| m.max(v.abs()));
                    peak_store(&s.in_level, peak);
                    if peak >= thr {
                        last_loud = Some(Instant::now());
                    }
                    // 400 ms naloop zodat korte pauzes (tussen tonen) niet afkappen
                    // alleen tijdens zenden (het andere programma zet de zender aan via CAT/TCI),
                    // zodat ontvangen audio nooit terugloopt en je microfoon gewoon blijft werken
                    let active = s.mox.load(Ordering::Relaxed)
                        && last_loud.map(|t| t.elapsed() < Duration::from_millis(400)).unwrap_or(false);
                    s.in_active.store(active, Ordering::Relaxed);
                    if active {
                        let _ = tx.try_send(block);
                    }
                }
    };
    let err = |e| eprintln!("extra in: {e}");
    let stream = match format {
        cpal::SampleFormat::F32 => dev.build_input_stream(&config, move |d: &[f32], _: &_| on_data(&mut d.iter().copied()), err, None),
        cpal::SampleFormat::I16 => {
            dev.build_input_stream(&config, move |d: &[i16], _: &_| on_data(&mut d.iter().map(|&v| v as f32 / 32768.0)), err, None)
        }
        other => return Err(tr!("niet ondersteund formaat {other:?}", "unsupported format {other:?}", "nicht unterstütztes Format {other:?}")),
    }
    .map_err(|e| e.to_string())?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(stream)
}

#[cfg(test)]
mod tests {
    use super::Resampler;
    #[test]
    fn resampler_lengte() {
        let mut r = Resampler::new(44100, 48000);
        let mut out = vec![];
        for _ in 0..10 {
            r.run(&vec![0.5; 441], &mut out);
        }
        assert!((out.len() as i64 - 4800).abs() <= 2, "{}", out.len());
    }
}

#[cfg(test)]
mod ws_tests {
    /// Alleen met de nagebootste engine (BOLTSTATION_MOCK_PORT); anders overslaan.
    #[test]
    fn ws_frames_naar_engine() {
        let Ok(port) = std::env::var("BOLTSTATION_MOCK_PORT") else { return };
        let port: u16 = port.parse().unwrap();
        let st = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        let (mut ws, _) = tungstenite::client(format!("ws://127.0.0.1:{port}/ws"), st).unwrap();
        ws.send(tungstenite::Message::Binary(vec![0x21, 1])).unwrap();
        let mut msg = vec![0x20u8];
        for i in 0..super::BLOCK {
            msg.extend_from_slice(&((i as f32 / 50.0).sin() * 0.5).to_le_bytes());
        }
        ws.send(tungstenite::Message::Binary(msg)).unwrap();
        // de mock stuurt 0x20 terug als 0x02 naar audio-aanvragers
        let _ = ws.get_mut().set_read_timeout(Some(std::time::Duration::from_secs(2)));
        let mut got_audio = false;
        for _ in 0..200 {
            if let Ok(tungstenite::Message::Binary(b)) = ws.read() {
                if b[0] == 0x02 && b.len() == 24 + 3840 {
                    got_audio = true;
                    break;
                }
            }
        }
        assert!(got_audio);
    }
}

//! Spraakgeheugen (DVK): WAV-bestanden per F-toets in `<data>/dvk`.
//! `F1.wav` … `F8.wav` plus `labels.json`. De interface neemt op, maakt de WAV
//! en speelt af; deze module bewaart alleen bestanden.

use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};

const MAX_BYTES: usize = 8 * 1024 * 1024;

fn dir() -> PathBuf {
    let d = crate::engine::data_dir().join("dvk");
    let _ = std::fs::create_dir_all(&d);
    d
}

fn slot_file(slot: u32) -> Result<PathBuf, String> {
    if (1..=8).contains(&slot) {
        Ok(dir().join(format!("F{slot}.wav")))
    } else {
        Err(format!("ongeldig geheugen: {slot}"))
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DvkSlot {
    slot: u32,
    bytes: u64,
}

#[tauri::command]
pub fn dvk_list() -> Vec<DvkSlot> {
    (1..=8)
        .filter_map(|slot| {
            let m = std::fs::metadata(dir().join(format!("F{slot}.wav"))).ok()?;
            Some(DvkSlot { slot, bytes: m.len() })
        })
        .collect()
}

/// WAV opslaan. Body = ruwe WAV-bytes, header `slot` = 1…8.
#[tauri::command]
pub fn dvk_save(request: Request<'_>) -> Result<(), String> {
    let slot: u32 = request
        .headers()
        .get("slot")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("geheugen ontbreekt")?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("verwacht WAV-bytes".into());
    };
    if data.len() < 44 || data.len() > MAX_BYTES || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err("geen geldig WAV-bestand (of groter dan 8 MB)".into());
    }
    std::fs::write(slot_file(slot)?, data).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn dvk_load(slot: u32) -> Result<Response, String> {
    let data = std::fs::read(slot_file(slot)?).map_err(|e| e.to_string())?;
    Ok(Response::new(data))
}

#[tauri::command]
pub fn dvk_delete(slot: u32) -> Result<(), String> {
    let p = slot_file(slot)?;
    if p.exists() {
        std::fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn dvk_labels() -> serde_json::Value {
    std::fs::read_to_string(dir().join("labels.json"))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_else(|| serde_json::json!({}))
}

#[tauri::command]
pub fn dvk_set_labels(labels: serde_json::Value) -> Result<(), String> {
    std::fs::write(dir().join("labels.json"), serde_json::to_string_pretty(&labels).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

// ── Opnemen (start/stop) ─────────────────────────────────────────────────
// Rechtstreeks van de geluidskaart (cpal), zodat de opname zo lang kan duren
// als je wilt. Het apparaat is hetzelfde als de microfoon in Audio (op naam
// gezocht), anders het standaard-invoerapparaat.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

const MAX_SECONDS: usize = 60;

struct Recording {
    stop: Arc<AtomicBool>,
    samples: Arc<Mutex<Vec<f32>>>,
    peak: Arc<AtomicU32>,
    rate: u32,
    thread: Option<std::thread::JoinHandle<()>>,
}

static REC: Mutex<Option<Recording>> = Mutex::new(None);

fn pick_device(name: Option<&str>) -> Result<cpal::Device, String> {
    use cpal::traits::{DeviceTrait, HostTrait};
    let host = cpal::default_host();
    if let Some(want) = name.filter(|n| !n.is_empty()) {
        let want_l = want.to_lowercase();
        if let Ok(devs) = host.input_devices() {
            for d in devs {
                if let Ok(n) = d.name() {
                    let l = n.to_lowercase();
                    if l == want_l || l.contains(&want_l) || want_l.contains(&l) {
                        return Ok(d);
                    }
                }
            }
        }
    }
    host.default_input_device().ok_or_else(|| "geen microfoon gevonden".to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecStatus {
    recording: bool,
    seconds: f32,
    peak: f32,
    device: String,
}

#[tauri::command]
pub fn dvk_rec_start(device: Option<String>) -> Result<RecStatus, String> {
    use cpal::traits::{DeviceTrait, StreamTrait};
    let mut g = REC.lock().unwrap();
    if g.is_some() {
        return Err("er loopt al een opname".into());
    }
    let dev = pick_device(device.as_deref())?;
    let dev_name = dev.name().unwrap_or_default();
    let cfg = dev.default_input_config().map_err(|e| format!("microfoon: {e}"))?;
    let rate = cfg.sample_rate().0;
    let channels = cfg.channels() as usize;
    let format = cfg.sample_format();
    let stop = Arc::new(AtomicBool::new(false));
    let samples = Arc::new(Mutex::new(Vec::<f32>::with_capacity(rate as usize * 10)));
    let peak = Arc::new(AtomicU32::new(0));
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let (st, sa, pk) = (stop.clone(), samples.clone(), peak.clone());
    let max = rate as usize * MAX_SECONDS;
    let thread = std::thread::spawn(move || {
        let push = move |frames: &mut dyn Iterator<Item = f32>| {
            let mut buf = sa.lock().unwrap();
            let mut p = f32::from_bits(pk.load(Ordering::Relaxed));
            for v in frames {
                if buf.len() < max {
                    buf.push(v);
                }
                p = p.max(v.abs());
            }
            pk.store(p.to_bits(), Ordering::Relaxed);
        };
        let err = |e: cpal::StreamError| eprintln!("dvk opname: {e}");
        let config: cpal::StreamConfig = cfg.into();
        let stream = match format {
            cpal::SampleFormat::F32 => dev.build_input_stream(
                &config,
                move |d: &[f32], _: &_| push(&mut d.chunks(channels).map(|f| f.iter().sum::<f32>() / channels as f32)),
                err,
                None,
            ),
            cpal::SampleFormat::I16 => dev.build_input_stream(
                &config,
                move |d: &[i16], _: &_| {
                    push(&mut d.chunks(channels).map(|f| f.iter().map(|&v| v as f32 / 32768.0).sum::<f32>() / channels as f32))
                },
                err,
                None,
            ),
            cpal::SampleFormat::I32 => dev.build_input_stream(
                &config,
                move |d: &[i32], _: &_| {
                    push(&mut d.chunks(channels).map(|f| f.iter().map(|&v| v as f32 / 2147483648.0).sum::<f32>() / channels as f32))
                },
                err,
                None,
            ),
            cpal::SampleFormat::U16 => dev.build_input_stream(
                &config,
                move |d: &[u16], _: &_| {
                    push(&mut d.chunks(channels).map(|f| f.iter().map(|&v| (v as f32 - 32768.0) / 32768.0).sum::<f32>() / channels as f32))
                },
                err,
                None,
            ),
            other => {
                let _ = ready_tx.send(Err(format!("niet ondersteund geluidsformaat: {other:?}")));
                return;
            }
        };
        let stream = match stream {
            Ok(s) => s,
            Err(e) => {
                let _ = ready_tx.send(Err(format!("microfoon openen: {e}")));
                return;
            }
        };
        if let Err(e) = stream.play() {
            let _ = ready_tx.send(Err(format!("microfoon starten: {e}")));
            return;
        }
        let _ = ready_tx.send(Ok(()));
        while !st.load(Ordering::Relaxed) {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        drop(stream);
    });
    ready_rx
        .recv_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| "microfoon reageert niet".to_string())??;
    *g = Some(Recording { stop, samples, peak, rate, thread: Some(thread) });
    Ok(RecStatus { recording: true, seconds: 0.0, peak: 0.0, device: dev_name })
}

#[tauri::command]
pub fn dvk_rec_status() -> RecStatus {
    let g = REC.lock().unwrap();
    match g.as_ref() {
        Some(r) => {
            let n = r.samples.lock().unwrap().len();
            let peak = f32::from_bits(r.peak.swap(0, Ordering::Relaxed));
            RecStatus { recording: true, seconds: n as f32 / r.rate as f32, peak, device: String::new() }
        }
        None => RecStatus { recording: false, seconds: 0.0, peak: 0.0, device: String::new() },
    }
}

/// Stoppen; geeft `[rate: u32 LE][f32 LE mono…]` terug.
#[tauri::command]
pub fn dvk_rec_stop() -> Result<Response, String> {
    let rec = REC.lock().unwrap().take().ok_or("er loopt geen opname")?;
    rec.stop.store(true, Ordering::Relaxed);
    let mut rec = rec;
    if let Some(t) = rec.thread.take() {
        let _ = t.join();
    }
    let samples = std::mem::take(&mut *rec.samples.lock().unwrap());
    let mut out = Vec::with_capacity(4 + samples.len() * 4);
    out.extend_from_slice(&rec.rate.to_le_bytes());
    for v in samples {
        out.extend_from_slice(&v.to_le_bytes());
    }
    Ok(Response::new(out))
}

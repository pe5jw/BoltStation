//! Spraakgeheugen (DVK): WAV-bestanden per F-toets in `<data>/dvk`.
//! `F1.wav` … `F8.wav` plus `labels.json`. De interface neemt op, maakt de WAV
//! en speelt af; deze module bewaart alleen bestanden.

use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};

const MAX_BYTES: usize = 8 * 1024 * 1024;

// ── operator ───────────────────────────────────────────────────────────────
// Bij multi-op heeft elke operator eigen opnames: <data>/dvk/<CALL>/F1.wav …,
// labels.json en letters/. De actieve operator staat in <data>/dvk/operator.txt,
// zodat de app, de webtoegang (engine-patch 10) en Not1MM-plus (N14, schrijft
// het bij Ctrl+O / OPON) hetzelfde gebruiken. Ontbreekt een bestand bij de
// operator, dan geldt dat van de gewone map (<data>/dvk).

fn base_dir() -> PathBuf {
    let d = crate::engine::data_dir().join("dvk");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Roepnaam als mapnaam: hoofdletters, cijfers en '-' ('/' wordt '-'), max. 16.
pub fn clean_operator(raw: &str) -> Option<String> {
    let s: String = raw.trim().to_ascii_uppercase().replace('/', "-");
    let ok = !s.is_empty() && s.len() <= 16 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    ok.then_some(s)
}

fn operator() -> Option<String> {
    let t = std::fs::read_to_string(base_dir().join("operator.txt")).ok()?;
    clean_operator(&t)
}

/// Map waarin opgeslagen wordt: die van de operator, anders de gewone.
fn dir() -> PathBuf {
    let base = base_dir();
    match operator() {
        Some(op) => {
            let d = base.join(op);
            let _ = std::fs::create_dir_all(&d);
            d
        }
        None => base,
    }
}

/// Bestand om te lezen: bij de operator, anders uit de gewone map.
fn read_file(name: &str) -> PathBuf {
    let own = dir().join(name);
    if own.is_file() {
        own
    } else {
        base_dir().join(name)
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DvkOperators {
    current: Option<String>,
    list: Vec<String>,
}

/// Actieve operator en de operators die een eigen map hebben.
#[tauri::command]
pub fn dvk_operator() -> DvkOperators {
    let mut list: Vec<String> = std::fs::read_dir(base_dir())
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter(|e| e.path().is_dir())
                .filter_map(|e| e.file_name().to_str().map(str::to_string))
                .filter(|n| n != "letters" && clean_operator(n).as_deref() == Some(n.as_str()))
                .collect()
        })
        .unwrap_or_default();
    list.sort();
    DvkOperators { current: operator(), list }
}

/// Operator kiezen (leeg = geen: de gewone map).
#[tauri::command]
pub fn dvk_set_operator(op: Option<String>) -> Result<(), String> {
    let f = base_dir().join("operator.txt");
    match op.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None => {
            if f.exists() {
                std::fs::remove_file(f).map_err(|e| e.to_string())?;
            }
            Ok(())
        }
        Some(raw) => {
            let op = clean_operator(raw).ok_or_else(|| tr!("ongeldige roepnaam: {raw}", "invalid callsign: {raw}", "ungültiges Rufzeichen: {raw}"))?;
            std::fs::create_dir_all(base_dir().join(&op)).map_err(|e| e.to_string())?;
            std::fs::write(f, op).map_err(|e| e.to_string())
        }
    }
}

fn slot_file(slot: u32) -> Result<PathBuf, String> {
    if (1..=8).contains(&slot) {
        Ok(dir().join(format!("F{slot}.wav")))
    } else {
        Err(tr!("ongeldig geheugen: {slot}", "invalid memory: {slot}", "ungültiger Speicher: {slot}"))
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DvkSlot {
    slot: u32,
    bytes: u64,
    /// uit de gewone map (de operator heeft dit geheugen niet zelf)
    shared: bool,
}

#[tauri::command]
pub fn dvk_list() -> Vec<DvkSlot> {
    let own = dir();
    let base = base_dir();
    (1..=8)
        .filter_map(|slot| {
            let name = format!("F{slot}.wav");
            if let Ok(m) = std::fs::metadata(own.join(&name)) {
                return Some(DvkSlot { slot, bytes: m.len(), shared: false });
            }
            let m = std::fs::metadata(base.join(&name)).ok()?;
            Some(DvkSlot { slot, bytes: m.len(), shared: own != base })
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
        .ok_or_else(|| tr!("geheugen ontbreekt", "memory missing", "Speicher fehlt"))?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err(tr!("verwacht WAV-bytes", "expected WAV bytes", "WAV-Bytes erwartet"));
    };
    if data.len() < 44 || data.len() > MAX_BYTES || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err(tr!("geen geldig WAV-bestand (of groter dan 8 MB)", "not a valid WAV file (or larger than 8 MB)", "keine gültige WAV-Datei (oder größer als 8 MB)"));
    }
    std::fs::write(slot_file(slot)?, data).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn dvk_load(slot: u32) -> Result<Response, String> {
    slot_file(slot)?;
    let data = std::fs::read(read_file(&format!("F{slot}.wav"))).map_err(|e| e.to_string())?;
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
    std::fs::read_to_string(read_file("labels.json"))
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
    host.default_input_device().ok_or_else(|| tr!("geen microfoon gevonden", "no microphone found", "kein Mikrofon gefunden"))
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
        return Err(tr!("er loopt al een opname", "a recording is already running", "es läuft bereits eine Aufnahme"));
    }
    let dev = pick_device(device.as_deref())?;
    let dev_name = dev.name().unwrap_or_default();
    let cfg = dev.default_input_config().map_err(|e| tr!("microfoon: {e}", "microphone: {e}", "Mikrofon: {e}"))?;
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
                let _ = ready_tx.send(Err(tr!("niet ondersteund geluidsformaat: {other:?}", "unsupported audio format: {other:?}", "nicht unterstütztes Audioformat: {other:?}")));
                return;
            }
        };
        let stream = match stream {
            Ok(s) => s,
            Err(e) => {
                let _ = ready_tx.send(Err(tr!("microfoon openen: {e}", "opening microphone: {e}", "Mikrofon öffnen: {e}")));
                return;
            }
        };
        if let Err(e) = stream.play() {
            let _ = ready_tx.send(Err(tr!("microfoon starten: {e}", "starting microphone: {e}", "Mikrofon starten: {e}")));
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
        .map_err(|_| tr!("microfoon reageert niet", "microphone does not respond", "Mikrofon reagiert nicht"))??;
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
    let rec = REC.lock().unwrap().take().ok_or_else(|| tr!("er loopt geen opname", "no recording running", "keine Aufnahme aktiv"))?;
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

// ── opnames uit de audio-analyse ──────────────────────────────────────────

fn recordings_dir() -> std::path::PathBuf {
    crate::engine::data_dir().join("recordings")
}

/// Opname uit de audio-analyse bewaren in <data>/recordings. Body = WAV-bytes,
/// header `name` = bestandsnaam (letters, cijfers, - _ .; eindigt op .wav).
#[tauri::command]
pub fn recording_save(request: Request<'_>) -> Result<String, String> {
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let ok = name.len() <= 80
        && name.ends_with(".wav")
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if !ok {
        return Err(tr!("ongeldige bestandsnaam: {name}", "invalid file name: {name}", "ungültiger Dateiname: {name}"));
    }
    let InvokeBody::Raw(data) = request.body() else {
        return Err(tr!("verwacht WAV-bytes", "expected WAV bytes", "WAV-Bytes erwartet"));
    };
    if data.len() < 44 || data.len() > 2 * MAX_BYTES || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err(tr!("geen geldig WAV-bestand (of groter dan 16 MB)", "not a valid WAV file (or larger than 16 MB)", "keine gültige WAV-Datei (oder größer als 16 MB)"));
    }
    let d = recordings_dir();
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let p = d.join(&name);
    std::fs::write(&p, data).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().to_string())
}

/// De map met opnames openen in de bestandsverkenner.
#[tauri::command]
pub fn recordings_open_dir() -> Result<(), String> {
    let d = recordings_dir();
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(&d).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(&d).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

// ── letters en cijfers voor loggers (Not1MM) ───────────────────────────────
// <data>/dvk/letters/a.wav … z.wav, 0.wav … 9.wav: Not1MM spelt daarmee roepnamen
// en volgnummers (contest/not1mm patch N4 zoekt in deze map).

fn letters_dir() -> PathBuf {
    let d = dir().join("letters");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Eén letter- of cijferbestand bewaren. Body = WAV-bytes, header `name` = a–z of 0–9.
#[tauri::command]
pub fn dvk_letter_save(request: Request<'_>) -> Result<(), String> {
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if name.len() != 1 || !name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()) {
        return Err(tr!("ongeldige naam: {name}", "invalid name: {name}", "ungültiger Name: {name}"));
    }
    let InvokeBody::Raw(data) = request.body() else {
        return Err(tr!("verwacht WAV-bytes", "expected WAV bytes", "WAV-Bytes erwartet"));
    };
    if data.len() < 44 || data.len() > MAX_BYTES || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err(tr!("geen geldig WAV-bestand", "not a valid WAV file", "keine gültige WAV-Datei"));
    }
    std::fs::write(letters_dir().join(format!("{name}.wav")), data).map_err(|e| e.to_string())
}

/// Hoeveel van de 36 letter- en cijferbestanden er zijn, en waar.
#[tauri::command]
pub fn dvk_letters_status() -> serde_json::Value {
    let d = letters_dir();
    let n = ('a'..='z')
        .chain('0'..='9')
        .filter(|c| d.join(format!("{c}.wav")).is_file())
        .count();
    serde_json::json!({ "count": n, "dir": d.to_string_lossy() })
}

// ── SSTV-beelden ───────────────────────────────────────────────────────────

fn sstv_dir() -> PathBuf {
    crate::engine::data_dir().join("sstv")
}

/// Ontvangen of verzonden SSTV-beeld bewaren in <data>/sstv. Body = PNG-bytes,
/// header `name` = bestandsnaam (letters, cijfers, - _ .; eindigt op .png).
#[tauri::command]
pub fn sstv_save(request: Request<'_>) -> Result<String, String> {
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let ok = name.len() <= 80
        && name.ends_with(".png")
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if !ok {
        return Err(tr!("ongeldige bestandsnaam: {name}", "invalid file name: {name}", "ungültiger Dateiname: {name}"));
    }
    let InvokeBody::Raw(data) = request.body() else {
        return Err(tr!("verwacht PNG-bytes", "expected PNG bytes", "PNG-Bytes erwartet"));
    };
    if data.len() < 8 || data.len() > 2 * MAX_BYTES || &data[1..4] != b"PNG" {
        return Err(tr!("geen geldig PNG-bestand", "not a valid PNG file", "keine gültige PNG-Datei"));
    }
    let d = sstv_dir();
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let p = d.join(&name);
    std::fs::write(&p, data).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().to_string())
}

/// De map met SSTV-beelden openen in de bestandsverkenner.
#[tauri::command]
pub fn sstv_open_dir() -> Result<(), String> {
    let d = sstv_dir();
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(&d).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(&d).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

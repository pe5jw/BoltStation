//! Logboek-opslag in `<data>/log`. Alles lokaal; geen internet.
//!
//! - `<id>.meta.json`  : instellingen van een log (naam, contest, eigen uitwisseling, macro's)
//! - `<id>.jsonl`      : één QSO per regel (JSON-object met een "id")
//! - `export/`         : ADIF- en Cabrillo-bestanden die de interface maakt
//! - `prullenbak/`     : verwijderde logs (worden niet echt gewist)
//! - `settings.json`   : koppelingen (N1MM-UDP-uitzending)
//!
//! De interface bepaalt de inhoud; deze module bewaakt alleen namen en paden.
//! Daarnaast: `n1mm_send` stuurt één UDP-bericht (N1MM-XML) naar het adres dat in
//! `settings.json` is ingesteld — nooit naar een adres dat de interface meegeeft.

use serde_json::Value;
use std::io::Write;
use std::path::PathBuf;

fn dir() -> PathBuf {
    let d = crate::engine::data_dir().join("log");
    let _ = std::fs::create_dir_all(&d);
    d
}

fn valid_id(id: &str) -> Result<(), String> {
    if !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        Ok(())
    } else {
        Err(tr!("ongeldige log-naam: {id}", "invalid log name: {id}", "ungültiger Logname: {id}"))
    }
}

fn read_qsos(id: &str) -> Result<Vec<Value>, String> {
    let p = dir().join(format!("{id}.jsonl"));
    let text = match std::fs::read_to_string(&p) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.to_string()),
    };
    Ok(text.lines().filter(|l| !l.trim().is_empty()).filter_map(|l| serde_json::from_str(l).ok()).collect())
}

/// Volledig herschrijven via een tijdelijk bestand, zodat een crash nooit een half log achterlaat.
fn write_qsos(id: &str, qsos: &[Value]) -> Result<(), String> {
    let p = dir().join(format!("{id}.jsonl"));
    let tmp = dir().join(format!("{id}.jsonl.tmp"));
    let mut f = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    for q in qsos {
        writeln!(f, "{}", serde_json::to_string(q).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    }
    f.sync_all().map_err(|e| e.to_string())?;
    drop(f);
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

fn qso_id(q: &Value) -> Option<&str> {
    q.get("id").and_then(Value::as_str)
}

#[tauri::command]
pub fn log_list() -> Result<Vec<Value>, String> {
    let mut out = vec![];
    for e in std::fs::read_dir(dir()).map_err(|e| e.to_string())?.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if let Some(id) = name.strip_suffix(".meta.json") {
            if let Ok(t) = std::fs::read_to_string(e.path()) {
                if let Ok(mut v) = serde_json::from_str::<Value>(&t) {
                    let count = read_qsos(id).map(|q| q.len()).unwrap_or(0);
                    if let Some(o) = v.as_object_mut() {
                        o.insert("id".into(), Value::String(id.into()));
                        o.insert("qsoCount".into(), Value::from(count));
                    }
                    out.push(v);
                }
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn log_load(id: String) -> Result<Value, String> {
    valid_id(&id)?;
    let meta = std::fs::read_to_string(dir().join(format!("{id}.meta.json")))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .unwrap_or(Value::Null);
    Ok(serde_json::json!({ "meta": meta, "qsos": read_qsos(&id)? }))
}

#[tauri::command]
pub fn log_save_meta(id: String, meta: Value) -> Result<(), String> {
    valid_id(&id)?;
    let p = dir().join(format!("{id}.meta.json"));
    std::fs::write(p, serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// QSO toevoegen (achteraan) of, als het id al bestaat, vervangen.
#[tauri::command]
pub fn log_put_qso(id: String, qso: Value) -> Result<(), String> {
    valid_id(&id)?;
    let qid = qso_id(&qso).ok_or_else(|| tr!("QSO zonder id", "QSO without id", "QSO ohne ID"))?.to_string();
    let mut qsos = read_qsos(&id)?;
    if let Some(i) = qsos.iter().position(|q| qso_id(q) == Some(qid.as_str())) {
        qsos[i] = qso;
        write_qsos(&id, &qsos)
    } else {
        // Toevoegen: alleen één regel bijschrijven
        let p = dir().join(format!("{id}.jsonl"));
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(p).map_err(|e| e.to_string())?;
        writeln!(f, "{}", serde_json::to_string(&qso).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        f.sync_data().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn log_delete_qso(id: String, qso_id_arg: String) -> Result<(), String> {
    valid_id(&id)?;
    let qsos: Vec<Value> = read_qsos(&id)?.into_iter().filter(|q| qso_id(q) != Some(qso_id_arg.as_str())).collect();
    write_qsos(&id, &qsos)
}

/// Log naar de prullenbak verplaatsen (niet wissen).
#[tauri::command]
pub fn log_delete(id: String) -> Result<(), String> {
    valid_id(&id)?;
    let trash = dir().join("prullenbak");
    std::fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    for ext in ["meta.json", "jsonl"] {
        let from = dir().join(format!("{id}.{ext}"));
        if from.exists() {
            std::fs::rename(&from, trash.join(format!("{id}-{stamp}.{ext}"))).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Exportbestand schrijven in `<data>/log/export`; geeft het volledige pad terug.
#[tauri::command]
pub fn log_export(file_name: String, content: String) -> Result<String, String> {
    let ok = !file_name.is_empty()
        && file_name.len() <= 120
        && file_name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        && !file_name.starts_with('.');
    if !ok {
        return Err(tr!("ongeldige bestandsnaam: {file_name}", "invalid file name: {file_name}", "ungültiger Dateiname: {file_name}"));
    }
    let d = dir().join("export");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let p = d.join(&file_name);
    std::fs::write(&p, content).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().to_string())
}

// ── Koppelingen ──────────────────────────────────────────────────────────

fn settings_path() -> PathBuf {
    dir().join("settings.json")
}

#[tauri::command]
pub fn log_settings() -> Value {
    std::fs::read_to_string(settings_path())
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_else(|| serde_json::json!({}))
}

#[tauri::command]
pub fn log_set_settings(settings: Value) -> Result<(), String> {
    std::fs::write(settings_path(), serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// Eén N1MM-bericht (XML) via UDP naar de ingestelde bestemming. Alleen als de
/// uitzending aan staat; de bestemming komt uit settings.json, niet van de interface.
#[tauri::command]
pub fn n1mm_send(xml: String) -> Result<(), String> {
    let s = log_settings();
    let n = s.get("n1mm").cloned().unwrap_or(Value::Null);
    if !n.get("enabled").and_then(Value::as_bool).unwrap_or(false) {
        return Ok(());
    }
    if xml.len() > 8192 {
        return Err(tr!("bericht te groot", "message too large", "Nachricht zu groß"));
    }
    let target = n.get("target").and_then(Value::as_str).unwrap_or("127.0.0.1:12060");
    let addr: std::net::SocketAddr = target.parse().map_err(|_| tr!("ongeldig adres: {target} (verwacht ip:poort)", "invalid address: {target} (expected ip:port)", "ungültige Adresse: {target} (erwartet ip:port)"))?;
    let local: std::net::SocketAddr = if addr.is_ipv4() { "0.0.0.0:0".parse().unwrap() } else { "[::]:0".parse().unwrap() };
    let sock = std::net::UdpSocket::bind(local).map_err(|e| e.to_string())?;
    if let std::net::IpAddr::V4(v4) = addr.ip() {
        if v4.is_broadcast() || v4.octets()[3] == 255 {
            sock.set_broadcast(true).map_err(|e| e.to_string())?;
        }
    }
    sock.send_to(xml.as_bytes(), addr).map_err(|e| e.to_string())?;
    Ok(())
}

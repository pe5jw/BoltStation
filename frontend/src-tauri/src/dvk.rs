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

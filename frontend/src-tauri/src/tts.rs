//! Tekst naar spraak voor de spraakgeheugens (DVK), met Piper — volledig lokaal.
//!
//! Piper is de losse binary 2023.11.14-2 van rhasspy/piper (MIT, geen Python nodig).
//! Piper en de stemmen worden alleen gedownload als je in de app op "Downloaden" drukt
//! (of je zet ze zelf neer); daarna werkt alles offline. Alles in `<data>/tts`:
//!
//!   tts/piper/…           Piper (piper.exe of piper, met espeak-ng-data)
//!   tts/voices/<id>.onnx  stemmen (+ .onnx.json en MODEL_CARD)
//!   tts/tts.json          instellingen: stemmen, snelheid, uitspraaklijsten, tekst per F-toets
//!
//! De nabewerking (bandfilter, compressie, 48 kHz) gebeurt in de interface (engine/tts.ts).

use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::ipc::Response;

use crate::engine::data_dir;

const PIPER_RELEASE: &str = "https://github.com/rhasspy/piper/releases/download/2023.11.14-2";
const VOICES_BASE: &str = "https://huggingface.co/rhasspy/piper-voices/resolve/main";

/// Stemmen met een vrije licentie (geen research-only of non-commercial).
pub struct VoiceInfo {
    pub id: &'static str,
    pub lang: &'static str,
    pub license: &'static str,
    pub note: &'static str,
}

pub const VOICES: &[VoiceInfo] = &[
    VoiceInfo { id: "en_US-bryce-medium", lang: "en", license: "public domain", note: "Amerikaans" },
    VoiceInfo { id: "en_US-norman-medium", lang: "en", license: "public domain", note: "Amerikaans" },
    VoiceInfo { id: "en_US-john-medium", lang: "en", license: "public domain", note: "Amerikaans" },
    VoiceInfo { id: "en_US-kristin-medium", lang: "en", license: "public domain", note: "Amerikaans" },
    VoiceInfo { id: "en_GB-cori-high", lang: "en", license: "public domain", note: "Brits" },
    VoiceInfo { id: "nl_BE-rdh-medium", lang: "nl", license: "CC0 1.0", note: "Vlaams" },
    VoiceInfo { id: "nl_NL-alex-medium", lang: "nl", license: "CC0", note: "Nederlands" },
    VoiceInfo { id: "nl_BE-nathalie-x_low", lang: "nl", license: "CC0", note: "Vlaams, lage kwaliteit (16 kHz)" },
    VoiceInfo { id: "nl_NL-mls-medium", lang: "nl", license: "CC BY 4.0 (naamsvermelding)", note: "Nederlands, meerdere sprekers" },
    // beperkte licentie: alleen niet-commercieel gebruik (prima voor amateurradio)
    VoiceInfo { id: "en_US-ryan-high", lang: "en", license: "CC BY-NC (niet-commercieel)", note: "Amerikaans, man" },
    VoiceInfo { id: "en_US-hfc_male-medium", lang: "en", license: "CC BY-NC (niet-commercieel)", note: "Amerikaans, man" },
    VoiceInfo { id: "en_US-hfc_female-medium", lang: "en", license: "CC BY-NC (niet-commercieel)", note: "Amerikaans, vrouw" },
];

fn dir() -> PathBuf {
    let d = data_dir().join("tts");
    let _ = std::fs::create_dir_all(&d);
    d
}
fn voices_dir() -> PathBuf {
    let d = dir().join("voices");
    let _ = std::fs::create_dir_all(&d);
    d
}

/// Geldige stem-id (ook voor stemmen die je zelf neerzet): letters, cijfers, _ en -.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() < 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Pad op Hugging Face: en_US-bryce-medium → en/en_US/bryce/medium/
fn voice_url_dir(id: &str) -> Option<String> {
    let mut it = id.splitn(3, '-');
    let locale = it.next()?;
    let name = it.next()?;
    let quality = it.next()?;
    let lang = locale.split('_').next()?;
    Some(format!("{VOICES_BASE}/{lang}/{locale}/{name}/{quality}"))
}

/// Piper-programma, als het er staat (ook in een submap "piper/" zoals in de zip).
fn piper_exe() -> Option<PathBuf> {
    let name = if cfg!(windows) { "piper.exe" } else { "piper" };
    let base = dir().join("piper");
    [base.join(name), base.join("piper").join(name)].into_iter().find(|p| p.is_file())
}

fn run(cmd: &mut Command) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().map_err(|e| format!("{e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().lines().last().map(str::to_string).unwrap_or_else(|| tr!("mislukt", "failed", "fehlgeschlagen")))
    }
}

/// Downloaden met de curl van het systeem (Windows 10+ en Linux hebben die).
fn download(url: &str, to: &Path) -> Result<(), String> {
    let tmp = to.with_extension("part");
    run(Command::new("curl").args(["-fsSL", "--retry", "2", "-o"]).arg(&tmp).arg(url))
        .map_err(|e| tr!("downloaden mislukt ({url}): {e}", "download failed ({url}): {e}", "Download fehlgeschlagen ({url}): {e}"))?;
    std::fs::rename(&tmp, to).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    id: String,
    lang: String,
    license: String,
    note: String,
    installed: bool,
    /// zelf neergezet, niet in de lijst met vrije stemmen
    custom: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsStatus {
    piper: bool,
    dir: String,
    voices: Vec<VoiceStatus>,
}

#[tauri::command]
pub fn tts_status() -> TtsStatus {
    let vd = voices_dir();
    let mut voices: Vec<VoiceStatus> = VOICES
        .iter()
        .map(|v| VoiceStatus {
            id: v.id.into(),
            lang: v.lang.into(),
            license: v.license.into(),
            note: v.note.into(),
            installed: vd.join(format!("{}.onnx", v.id)).is_file(),
            custom: false,
        })
        .collect();
    // zelf neergezette stemmen ook tonen (licentie: zelf controleren)
    if let Ok(rd) = std::fs::read_dir(&vd) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if let Some(id) = n.strip_suffix(".onnx") {
                if valid_id(id) && !VOICES.iter().any(|v| v.id == id) {
                    voices.push(VoiceStatus {
                        id: id.into(),
                        lang: if id.starts_with("nl") { "nl".into() } else { "en".into() },
                        license: "zelf controleren (MODEL_CARD)".into(),
                        note: "zelf neergezet".into(),
                        installed: true,
                        custom: true,
                    });
                }
            }
        }
    }
    TtsStatus { piper: piper_exe().is_some(), dir: dir().display().to_string(), voices }
}

/// Piper downloaden en uitpakken (alleen op verzoek).
#[tauri::command]
pub async fn tts_install_piper() -> Result<TtsStatus, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let base = dir().join("piper");
        let _ = std::fs::create_dir_all(&base);
        let (file, url) = if cfg!(windows) {
            ("piper_windows_amd64.zip", format!("{PIPER_RELEASE}/piper_windows_amd64.zip"))
        } else {
            ("piper_linux_x86_64.tar.gz", format!("{PIPER_RELEASE}/piper_linux_x86_64.tar.gz"))
        };
        let archive = base.join(file);
        download(&url, &archive)?;
        // Windows 10+ heeft tar (bsdtar) dat ook zip uitpakt
        let mut cmd = Command::new("tar");
        if cfg!(windows) {
            cmd.arg("-xf");
        } else {
            cmd.arg("-xzf");
        }
        run(cmd.arg(&archive).arg("-C").arg(&base)).map_err(|e| tr!("uitpakken mislukt: {e}", "unpacking failed: {e}", "Entpacken fehlgeschlagen: {e}"))?;
        let _ = std::fs::remove_file(&archive);
        if piper_exe().is_none() {
            return Err(tr!("Piper uitgepakt, maar het programma is niet gevonden.", "Piper unpacked, but the program was not found.", "Piper entpackt, aber das Programm wurde nicht gefunden."));
        }
        Ok(tts_status())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Een stem downloaden (.onnx, .onnx.json en MODEL_CARD) — alleen op verzoek.
#[tauri::command]
pub async fn tts_install_voice(id: String) -> Result<TtsStatus, String> {
    if !valid_id(&id) {
        return Err(tr!("ongeldige stem", "invalid voice", "ungültige Stimme"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let base = voice_url_dir(&id).ok_or_else(|| tr!("ongeldige stem", "invalid voice", "ungültige Stimme"))?;
        let vd = voices_dir();
        download(&format!("{base}/{id}.onnx.json"), &vd.join(format!("{id}.onnx.json")))?;
        let _ = download(&format!("{base}/MODEL_CARD"), &vd.join(format!("{id}.MODEL_CARD.txt")));
        download(&format!("{base}/{id}.onnx"), &vd.join(format!("{id}.onnx")))?;
        Ok(tts_status())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn tts_remove_voice(id: String) -> Result<TtsStatus, String> {
    if !valid_id(&id) {
        return Err(tr!("ongeldige stem", "invalid voice", "ungültige Stimme"));
    }
    let vd = voices_dir();
    for ext in ["onnx", "onnx.json", "compat.json", "MODEL_CARD.txt"] {
        let _ = std::fs::remove_file(vd.join(format!("{id}.{ext}")));
    }
    Ok(tts_status())
}

/// Kopie van het stem-config voor de Piper-binary: die weigert het hele bestand als de
/// klankentabel een sleutel van meer dan één teken heeft (bv. "at" in nl_NL-alex-medium).
/// Zulke sleutels kan espeak nooit opleveren, dus weglaten verandert niets aan de klank.
fn clean_config(json: &Path, voice: &str) -> Result<PathBuf, String> {
    let src = std::fs::read_to_string(json).map_err(|e| tr!("config van {voice}: {e}", "config of {voice}: {e}", "Konfiguration von {voice}: {e}"))?;
    let mut v: serde_json::Value = serde_json::from_str(&src).map_err(|e| tr!("config van {voice}: {e}", "config of {voice}: {e}", "Konfiguration von {voice}: {e}"))?;
    let single = |k: &str| k.chars().count() == 1;
    let mut dropped = 0usize;
    if let Some(m) = v.get_mut("phoneme_id_map").and_then(|m| m.as_object_mut()) {
        let before = m.len();
        m.retain(|k, _| single(k));
        dropped += before - m.len();
    }
    if let Some(m) = v.get_mut("phoneme_map").and_then(|m| m.as_object_mut()) {
        let before = m.len();
        m.retain(|k, to| {
            single(k) && to.as_array().map(|a| a.iter().all(|t| t.as_str().map(single).unwrap_or(false))).unwrap_or(false)
        });
        dropped += before - m.len();
    }
    if dropped == 0 {
        return Ok(json.to_path_buf());
    }
    let d = voices_dir().join(".piper");
    let _ = std::fs::create_dir_all(&d);
    let out = d.join(format!("{voice}.onnx.json"));
    std::fs::write(&out, serde_json::to_string(&v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(out)
}

/// Samplerate van een stem uit het .onnx.json-bestand.
fn voice_rate(json: &Path) -> u32 {
    std::fs::read_to_string(json)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v["audio"]["sample_rate"].as_u64())
        .unwrap_or(22_050) as u32
}

/// Nieuwere stemmen (getraind met piper1-gpl, bv. nl_NL-alex) hebben in phoneme_id_map ook
/// klanken van meer dan één teken. De losse Piper-binary weigert die ("is not a single
/// codepoint"), terwijl hij ze nooit gebruikt: hij zet tekst per teken om. Dan maken we een
/// kopie zonder die items (`<id>.compat.json`) en geven die mee.
fn compat_config(json: &Path) -> Result<PathBuf, String> {
    let src = std::fs::read_to_string(json).map_err(|e| format!("{}: {e}", json.display()))?;
    let mut v: serde_json::Value = serde_json::from_str(&src).map_err(|e| tr!("stem-config: {e}", "voice config: {e}", "Stimmen-Konfiguration: {e}"))?;
    let mut changed = false;
    for key in ["phoneme_id_map", "phoneme_map"] {
        if let Some(m) = v.get_mut(key).and_then(|m| m.as_object_mut()) {
            let before = m.len();
            m.retain(|k, _| k.chars().count() == 1);
            changed |= m.len() != before;
        }
    }
    if let Some(m) = v.get_mut("phoneme_map").and_then(|m| m.as_object_mut()) {
        for to in m.values_mut() {
            if let Some(a) = to.as_array_mut() {
                let before = a.len();
                a.retain(|x| x.as_str().map(|s| s.chars().count() == 1).unwrap_or(false));
                changed |= a.len() != before;
            }
        }
    }
    if !changed {
        return Ok(json.to_path_buf());
    }
    let name = json.file_name().and_then(|n| n.to_str()).unwrap_or("voice.onnx.json");
    let out = json.with_file_name(name.replace(".onnx.json", ".compat.json"));
    std::fs::write(&out, serde_json::to_string(&v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(out)
}

/// Tekst uitspreken. Antwoord: [samplerate u32 LE][16-bit PCM mono].
#[tauri::command]
pub async fn tts_synth(text: String, voice: String, speed: f32, speaker: Option<u32>) -> Result<Response, String> {
    if !valid_id(&voice) {
        return Err(tr!("ongeldige stem", "invalid voice", "ungültige Stimme"));
    }
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err(tr!("geen tekst", "no text", "kein Text"));
    }
    if text.len() > 2000 {
        return Err(tr!("tekst te lang (max. 2000 tekens)", "text too long (max. 2000 characters)", "Text zu lang (max. 2000 Zeichen)"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let exe = piper_exe().ok_or_else(|| tr!("Piper is nog niet geïnstalleerd.", "Piper is not installed yet.", "Piper ist noch nicht installiert."))?;
        let model = voices_dir().join(format!("{voice}.onnx"));
        let json = voices_dir().join(format!("{voice}.onnx.json"));
        if !model.is_file() {
            return Err(tr!("Stem {voice} is niet geïnstalleerd.", "Voice {voice} is not installed.", "Stimme {voice} ist nicht installiert."));
        }
        let rate = voice_rate(&json);
        let json = clean_config(&json, &voice)?;
        let json = compat_config(&json)?;
        let exe_dir = exe.parent().unwrap_or(Path::new(".")).to_path_buf();
        let speed = speed.clamp(0.5, 2.0);
        let mut cmd = Command::new(&exe);
        cmd.arg("--model")
            .arg(&model)
            .arg("--config")
            .arg(&json)
            .arg("--output_raw")
            .arg("--length_scale")
            .arg(format!("{:.3}", 1.0 / speed))
            .current_dir(&exe_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(s) = speaker {
            cmd.arg("--speaker").arg(s.to_string());
        }
        let espeak = exe_dir.join("espeak-ng-data");
        if espeak.is_dir() {
            cmd.arg("--espeak_data").arg(&espeak);
        }
        #[cfg(not(windows))]
        cmd.env("LD_LIBRARY_PATH", &exe_dir);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let mut child = cmd.spawn().map_err(|e| tr!("Piper starten mislukt: {e}", "starting Piper failed: {e}", "Piper-Start fehlgeschlagen: {e}"))?;
        // één regel per keer: Piper leest per regel
        let line = text.replace(['\r', '\n'], " ");
        child.stdin.take().ok_or_else(|| tr!("geen stdin", "no stdin", "kein stdin"))?.write_all(format!("{line}\n").as_bytes()).map_err(|e| e.to_string())?;
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        if !out.status.success() || out.stdout.is_empty() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!("Piper: {}", err.trim().lines().last().map(str::to_string).unwrap_or_else(|| tr!("geen uitvoer", "no output", "keine Ausgabe"))));
        }
        let mut data = Vec::with_capacity(4 + out.stdout.len());
        data.extend_from_slice(&rate.to_le_bytes());
        data.extend_from_slice(&out.stdout);
        Ok(Response::new(data))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Instellingen (vrije JSON, de interface bepaalt de inhoud).
#[tauri::command]
pub fn tts_settings() -> serde_json::Value {
    std::fs::read_to_string(dir().join("tts.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(serde_json::json!({}))
}

#[tauri::command]
pub fn tts_set_settings(settings: serde_json::Value) -> Result<(), String> {
    let s = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    if s.len() > 256 * 1024 {
        return Err(tr!("instellingen te groot", "settings too large", "Einstellungen zu groß"));
    }
    std::fs::write(dir().join("tts.json"), s).map_err(|e| e.to_string())
}

/// De map openen (om zelf een stem neer te zetten of MODEL_CARDs te lezen).
#[tauri::command]
pub fn tts_open_dir() -> Result<(), String> {
    let d = dir();
    #[cfg(windows)]
    let r = Command::new("explorer").arg(&d).spawn();
    #[cfg(not(windows))]
    let r = Command::new("xdg-open").arg(&d).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_dir() {
        assert_eq!(
            voice_url_dir("en_US-bryce-medium").unwrap(),
            format!("{VOICES_BASE}/en/en_US/bryce/medium")
        );
        assert_eq!(
            voice_url_dir("nl_BE-nathalie-x_low").unwrap(),
            format!("{VOICES_BASE}/nl/nl_BE/nathalie/x_low")
        );
    }

    #[test]
    fn compat() {
        let d = std::env::temp_dir().join("bs-tts-test");
        let _ = std::fs::create_dir_all(&d);
        let j = d.join("x-y-medium.onnx.json");
        std::fs::write(&j, r#"{"audio":{"sample_rate":22050},"phoneme_id_map":{"a":[1],"at":[161],"ʦ":[5]},"phoneme_map":{}}"#).unwrap();
        let c = compat_config(&j).unwrap();
        assert!(c.ends_with("x-y-medium.compat.json"));
        let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&c).unwrap()).unwrap();
        let m = v["phoneme_id_map"].as_object().unwrap();
        assert!(m.contains_key("a") && m.contains_key("ʦ") && !m.contains_key("at"));
        let ok = d.join("p-q-medium.onnx.json");
        std::fs::write(&ok, r#"{"phoneme_id_map":{"a":[1]}}"#).unwrap();
        assert_eq!(compat_config(&ok).unwrap(), ok);
    }

    #[test]
    fn clean() {
        let d = std::env::temp_dir().join("bs-tts-test");
        let _ = std::fs::create_dir_all(&d);
        let j = d.join("x.onnx.json");
        std::fs::write(&j, r#"{"audio":{"sample_rate":22050},"phoneme_map":{},"phoneme_id_map":{"a":[1],"at":[161],"ʊ":[2]}}"#).unwrap();
        let v = clean_config(&j, "test-clean").unwrap();
        let s: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&v).unwrap()).unwrap();
        let m = s["phoneme_id_map"].as_object().unwrap();
        assert!(m.contains_key("a") && m.contains_key("ʊ") && !m.contains_key("at"));
        // schoon bestand: origineel blijft in gebruik
        std::fs::write(&j, r#"{"phoneme_id_map":{"a":[1]}}"#).unwrap();
        assert_eq!(clean_config(&j, "test-clean").unwrap(), j);
    }

    #[test]
    fn ids() {
        assert!(valid_id("nl_NL-mls-medium"));
        assert!(!valid_id("../x"));
        assert!(!valid_id("a b"));
        for v in VOICES {
            assert!(valid_id(v.id) && voice_url_dir(v.id).is_some());
        }
    }
}

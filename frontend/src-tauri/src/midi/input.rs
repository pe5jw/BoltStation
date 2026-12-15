//! MIDI-ingangen opsommen en openen.
//!   Windows: WinMM via midir (geen extra installatie nodig)
//!   Linux  : ALSA raw MIDI-apparaten /dev/snd/midiC*D* direct lezen
//!            (zoals BoltCatControl; geen bibliotheek nodig om te bouwen of te draaien)

use super::message::{MidiMessage, MidiParser};

pub type OnMessage = Box<dyn FnMut(MidiMessage) + Send + 'static>;
/// Wordt aangeroepen als het apparaat wegvalt (losgekoppeld, leesfout).
pub type OnLost = Box<dyn FnOnce() + Send + 'static>;

/// Open ingang; sluit bij drop.
pub struct MidiInputHandle {
    pub name: String,
    #[cfg(windows)]
    _conn: midir::MidiInputConnection<()>,
    #[cfg(target_os = "linux")]
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

#[cfg(target_os = "linux")]
impl Drop for MidiInputHandle {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

// ── Windows ──────────────────────────────────────────────────────────────
#[cfg(windows)]
pub fn list() -> Vec<String> {
    let Ok(mi) = midir::MidiInput::new("BoltStation") else { return vec![] };
    mi.ports().iter().filter_map(|p| mi.port_name(p).ok()).collect()
}

#[cfg(windows)]
pub fn open(name: &str, mut on_message: OnMessage, _on_lost: OnLost) -> Result<MidiInputHandle, String> {
    let mut mi = midir::MidiInput::new("BoltStation").map_err(|e| e.to_string())?;
    mi.ignore(midir::Ignore::All); // sysex, clock, active sensing
    let port = mi
        .ports()
        .into_iter()
        .find(|p| mi.port_name(p).map(|n| n == name).unwrap_or(false))
        .ok_or_else(|| tr!("MIDI-apparaat '{name}' niet gevonden", "MIDI device '{name}' not found", "MIDI-Gerät '{name}' nicht gefunden"))?;
    let mut parser = MidiParser::default();
    let mut buf = Vec::new();
    let conn = mi
        .connect(
            &port,
            "BoltStation-in",
            move |_, bytes, _| {
                buf.clear();
                parser.feed(bytes, &mut buf);
                for m in buf.drain(..) {
                    on_message(m);
                }
            },
            (),
        )
        .map_err(|e| tr!("kan '{name}' niet openen: {e}", "cannot open '{name}': {e}", "'{name}' kann nicht geöffnet werden: {e}"))?;
    Ok(MidiInputHandle { name: name.to_string(), _conn: conn })
}

// ── Linux ────────────────────────────────────────────────────────────────
#[cfg(target_os = "linux")]
fn devices() -> Vec<(String, std::path::PathBuf)> {
    let mut out = vec![];
    let mut paths: Vec<_> = std::fs::read_dir("/dev/snd")
        .map(|rd| {
            rd.filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.file_name().and_then(|n| n.to_str()).map_or(false, |n| n.starts_with("midiC")))
                .collect()
        })
        .unwrap_or_default();
    paths.sort();
    for path in paths {
        let file = path.file_name().unwrap().to_string_lossy().to_string(); // midiC1D0
        let card = file[5..].split('D').next().unwrap_or("?").to_string();
        let id = std::fs::read_to_string(format!("/proc/asound/card{card}/id"))
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|_| format!("kaart {card}"));
        out.push((format!("{id} ({file})"), path));
    }
    // Test-ingang (alleen als de variabele gezet is): een named pipe als "Test-MIDI",
    // zodat de volledige MIDI-weg zonder controller getest kan worden.
    if let Some(p) = std::env::var_os("BOLTSTATION_MIDI_TEST_DEV") {
        out.push(("Test-MIDI".into(), std::path::PathBuf::from(p)));
    }
    out
}

#[cfg(target_os = "linux")]
pub fn list() -> Vec<String> {
    devices().into_iter().map(|d| d.0).collect()
}

#[cfg(target_os = "linux")]
pub fn open(name: &str, mut on_message: OnMessage, on_lost: OnLost) -> Result<MidiInputHandle, String> {
    use std::io::Read;
    use std::os::unix::io::AsRawFd;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    let (_, path) = devices()
        .into_iter()
        .find(|d| d.0.eq_ignore_ascii_case(name))
        .ok_or_else(|| tr!("MIDI-apparaat '{name}' niet gevonden", "MIDI device '{name}' not found", "MIDI-Gerät '{name}' nicht gefunden"))?;
    let mut file = std::fs::File::open(&path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            tr!(
                "Geen toegang tot {}. Voeg je gebruiker toe aan de groep 'audio' (sudo usermod -aG audio $USER) en log opnieuw in.",
                "No access to {}. Add your user to the 'audio' group (sudo usermod -aG audio $USER) and log in again.",
                "Kein Zugriff auf {}. Benutzer zur Gruppe 'audio' hinzufügen (sudo usermod -aG audio $USER) und neu anmelden.";
                path.display()
            )
        } else {
            tr!("kan {} niet openen: {e}", "cannot open {}: {e}", "{} kann nicht geöffnet werden: {e}"; path.display())
        }
    })?;
    let stop = Arc::new(AtomicBool::new(false));
    let stop2 = stop.clone();
    std::thread::Builder::new()
        .name(format!("MIDI {name}"))
        .spawn(move || {
            let fd = file.as_raw_fd();
            let mut parser = MidiParser::default();
            let mut buf = [0u8; 64];
            let mut msgs = Vec::new();
            let mut lost = false;
            while !stop2.load(Ordering::SeqCst) {
                // poll met time-out, zodat sluiten (stop) niet op een blokkerende read wacht
                let mut pfd = libc::pollfd { fd, events: libc::POLLIN, revents: 0 };
                let r = unsafe { libc::poll(&mut pfd, 1, 200) };
                if r < 0 {
                    lost = true;
                    break;
                }
                if r == 0 {
                    continue;
                }
                if pfd.revents & (libc::POLLERR | libc::POLLHUP | libc::POLLNVAL) != 0 {
                    lost = true;
                    break;
                }
                match file.read(&mut buf) {
                    Ok(0) | Err(_) => {
                        lost = true;
                        break;
                    }
                    Ok(n) => {
                        parser.feed(&buf[..n], &mut msgs);
                        for m in msgs.drain(..) {
                            on_message(m);
                        }
                    }
                }
            }
            if lost && !stop2.load(Ordering::SeqCst) {
                on_lost();
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(MidiInputHandle { name: name.to_string(), stop })
}

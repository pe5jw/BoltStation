//! Pc-klok: status tonen en (Windows) de tijdservice goed zetten.
//! Status vraagt geen beheerrechten. Instellen en bijzetten wel: dan start
//! BoltStation een PowerShell-script met "Als administrator uitvoeren" en
//! Windows vraagt de gebruiker om toestemming (UAC). Niets gebeurt zonder klik.

use std::process::Command;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClockStatus {
    platform: String,
    /// echte tijd − pc-tijd in ms, gemeten met NTP (None als het niet lukte)
    offset_ms: Option<f64>,
    offset_error: Option<String>,
    server: String,
    /// uitvoer van `w32tm /query /status` (Windows) of `timedatectl` (Linux)
    status: String,
    /// uitvoer van `w32tm /stripchart` (alleen Windows)
    stripchart: String,
}

/// Alleen gewone hostnamen/IP's (met optionele poort): komt in een script terecht.
fn safe_server(s: &str) -> Result<String, String> {
    let s = s.trim();
    if s.is_empty() || s.len() > 253 || !s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':') {
        return Err(tr!("ongeldige tijdserver", "invalid time server", "ungültiger Zeitserver"));
    }
    Ok(s.to_string())
}

fn run(cmd: &str, args: &[&str]) -> String {
    let mut c = Command::new(cmd);
    c.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    match c.output() {
        Ok(o) => {
            let mut s = String::from_utf8_lossy(&o.stdout).to_string();
            let e = String::from_utf8_lossy(&o.stderr);
            if !e.trim().is_empty() {
                s.push_str(&e);
            }
            s.trim_end().to_string()
        }
        Err(e) => format!("{cmd} {}: {e}", not_started()),
    }
}

fn not_started() -> String {
    tr!("kon niet starten", "could not start", "konnte nicht starten")
}

#[tauri::command]
pub async fn clock_status(server: String) -> Result<ClockStatus, String> {
    let server = safe_server(&server)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (offset_ms, offset_error) = match crate::ntp::query(&server) {
            Ok(r) => (Some(r.offset_ms()), None),
            Err(e) => (None, Some(e)),
        };
        if cfg!(windows) {
            let mut status = run("w32tm", &["/query", "/status"]);
            if status.contains("0x80070005") {
                status.push_str(&tr!("\n(Zonder beheerrechten laat Windows deze status niet altijd zien; de afwijking hierboven is wel gemeten.)", "\n(Without admin rights Windows does not always show this status; the offset above was measured.)", "\n(Ohne Administratorrechte zeigt Windows diesen Status nicht immer an; die Abweichung oben wurde gemessen.)"));
            }
            let host = server.split(':').next().unwrap_or(&server).to_string();
            let strip = run("w32tm", &["/stripchart", &format!("/computer:{host}"), "/samples:3", "/dataonly"]);
            ClockStatus { platform: "windows".into(), offset_ms, offset_error, server, status, stripchart: strip }
        } else {
            let mut status = run("timedatectl", &["status"]);
            let sync = run("timedatectl", &["timesync-status"]);
            if !sync.is_empty() && !sync.contains(&not_started()) && !sync.contains("Failed") {
                status.push_str("\n\n");
                status.push_str(&sync);
            }
            ClockStatus { platform: "linux".into(), offset_ms, offset_error, server, status, stripchart: String::new() }
        }
    })
    .await
    .map_err(|e| e.to_string())
}

// ── Windows: als administrator uitvoeren ───────────────────────────────

/// base64 van UTF-16LE, voor `powershell -EncodedCommand` (geen quoting-gedoe).
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn encode_ps(script: &str) -> String {
    let bytes: Vec<u8> = script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for ch in bytes.chunks(3) {
        let b = [ch[0], *ch.get(1).unwrap_or(&0), *ch.get(2).unwrap_or(&0)];
        let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if ch.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if ch.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// Het script dat de tijdservice instelt. Volgorde telt: eerst de service
/// starten, anders faalt `w32tm /config` met "De service is niet gestart".
#[cfg_attr(not(windows), allow(dead_code))]
fn setup_script(server: &str, interval_s: u32) -> String {
    format!(
        r#"sc.exe config w32time start= auto
Start-Service w32time
w32tm /config /manualpeerlist:"{server},0x9" /syncfromflags:manual /reliable:no /update
reg add HKLM\SYSTEM\CurrentControlSet\Services\W32Time\TimeProviders\NtpClient /v SpecialPollInterval /t REG_DWORD /d {interval_s} /f
Restart-Service w32time
Start-Sleep -Seconds 2
w32tm /resync /force
w32tm /query /status
"#
    )
}

#[cfg_attr(not(windows), allow(dead_code))]
fn resync_script() -> String {
    "Start-Service w32time\nw32tm /resync /force\nw32tm /query /status\n".into()
}

#[cfg(windows)]
fn run_elevated(script: &str) -> Result<String, String> {
    let dir = crate::engine::data_dir().join("logs");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let log = dir.join("pc-klok.log");
    let _ = std::fs::remove_file(&log);
    let log_s = log.to_string_lossy().replace('\'', "''");
    // binnen: het eigenlijke werk, alle uitvoer naar het logbestand
    let inner = format!("& {{\n{script}}} *> '{log_s}'\n");
    // buiten: verhoogd starten en wachten; UAC geweigerd = fout
    let outer = format!(
        "$p = Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','{}'\nexit $p.ExitCode\n",
        encode_ps(&inner)
    );
    let mut c = Command::new("powershell");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encode_ps(&outer)]);
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    let o = c.output().map_err(|e| tr!("PowerShell kon niet starten: {e}", "PowerShell could not start: {e}", "PowerShell konnte nicht starten: {e}"))?;
    if !log.exists() {
        let err = String::from_utf8_lossy(&o.stderr);
        if err.contains("canceled") || err.contains("geannuleerd") || err.contains("1223") {
            return Err(tr!("Geen toestemming gegeven (Windows vroeg om beheerrechten).", "Permission not given (Windows asked for admin rights).", "Keine Berechtigung erteilt (Windows fragte nach Administratorrechten)."));
        }
        return Err(tr!("Het script is niet uitgevoerd. {}", "The script did not run. {}", "Das Skript wurde nicht ausgeführt. {}"; err.trim()));
    }
    Ok(String::new())
}

#[cfg(windows)]
fn read_utf16_or_utf8(p: &std::path::Path) -> String {
    let b = std::fs::read(p).unwrap_or_default();
    if b.len() >= 2 && b[0] == 0xFF && b[1] == 0xFE {
        let u: Vec<u16> = b[2..].chunks(2).map(|c| u16::from_le_bytes([c[0], *c.get(1).unwrap_or(&0)])).collect();
        String::from_utf16_lossy(&u)
    } else {
        String::from_utf8_lossy(&b).to_string()
    }
}

#[tauri::command]
pub async fn clock_setup(server: String, interval_s: u32) -> Result<String, String> {
    let server = safe_server(&server)?;
    let host = server.split(':').next().unwrap_or(&server).to_string();
    let interval_s = interval_s.clamp(300, 86_400);
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || run_elevated(&setup_script(&host, interval_s)).map(|_| read_log()))
            .await
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = (host, interval_s);
        Err(tr!("Op Linux: zet de tijdsynchronisatie aan met `sudo timedatectl set-ntp true`.", "On Linux: turn on time sync with `sudo timedatectl set-ntp true`.", "Unter Linux: Zeitsynchronisation mit `sudo timedatectl set-ntp true` einschalten."))
    }
}

#[tauri::command]
pub async fn clock_resync() -> Result<String, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || run_elevated(&resync_script()).map(|_| read_log()))
            .await
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        Err(tr!("Op Linux: `sudo timedatectl set-ntp true` (systemd-timesyncd zet de klok dan zelf bij).", "On Linux: `sudo timedatectl set-ntp true` (systemd-timesyncd then keeps the clock right).", "Unter Linux: `sudo timedatectl set-ntp true` (systemd-timesyncd stellt die Uhr dann selbst)."))
    }
}

#[cfg(windows)]
fn read_log() -> String {
    let p = crate::engine::data_dir().join("logs").join("pc-klok.log");
    read_utf16_or_utf8(&p).trim_start_matches('\u{feff}').trim_end().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_utf16() {
        // "ab" → UTF-16LE 61 00 62 00 → YQBiAA==
        assert_eq!(encode_ps("ab"), "YQBiAA==");
        assert_eq!(encode_ps("a"), "YQA=");
    }

    #[test]
    fn server_controle() {
        assert!(safe_server("pool.ntp.org").is_ok());
        assert!(safe_server("192.168.1.1:123").is_ok());
        assert!(safe_server("x; rm -rf").is_err());
        assert!(safe_server("a'b").is_err());
        assert!(safe_server("").is_err());
    }

    #[test]
    fn script_volgorde() {
        let s = setup_script("pool.ntp.org", 3600);
        let start = s.find("Start-Service").unwrap();
        let cfg = s.find("w32tm /config").unwrap();
        assert!(start < cfg, "service moet vóór /config gestart zijn");
        assert!(s.contains("/d 3600 /f"));
        assert!(s.contains("pool.ntp.org,0x9"));
    }
}

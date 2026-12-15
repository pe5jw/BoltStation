//! WSJT-X (of WS) vanuit BoltStation starten en stoppen, met een eigen
//! instellingenbestand (`--rig-name=BoltStation`). Vóór elke start zet BoltStation
//! een vaste set instellingen in dat ini-bestand (roepnaam, locator, TCI, audio,
//! PTT, UDP); al het andere laat het staan. Het ini-bestand hoort bij WSJT-X en
//! staat waar WSJT-X het zoekt (%LOCALAPPDATA%\WSJT-X - BoltStation\ of
//! ~/.config/WSJT-X - BoltStation.ini). BoltStations eigen keuzes (pad, automatisch
//! starten) staan in data/wsjtx-run.json.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const RIG_NAME: &str = "BoltStation";

static CHILD: Mutex<Option<Child>> = Mutex::new(None);

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RunConfig {
    /// gekozen programma (leeg = het eerste dat gevonden wordt)
    pub path: String,
    /// automatisch starten met BoltStation (eerste verbinding met de radio)
    pub auto_start: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Install {
    pub path: String,
    /// "WSJT-X", "WS" of de bestandsnaam
    pub kind: String,
    /// naam/versie uit het Windows-register, als bekend
    pub label: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunStatus {
    running: bool,
    pid: Option<u32>,
    /// het programma dat BoltStation zou starten
    path: String,
    ini_path: String,
    ini_exists: bool,
    config: RunConfig,
    installs: Vec<Install>,
    /// melding van het laatste afsluiten (bijv. als WSJT-X meteen stopte)
    last_exit: Option<String>,
}

static LAST_EXIT: Mutex<Option<String>> = Mutex::new(None);
/// zoekresultaat onthouden: het register doorzoeken duurt even
static FOUND: Mutex<Option<(Instant, Vec<Install>)>> = Mutex::new(None);
const FIND_TTL: Duration = Duration::from_secs(300);

fn find_cached(force: bool) -> Vec<Install> {
    if !force {
        if let Some((t, v)) = FOUND.lock().unwrap().as_ref() {
            if t.elapsed() < FIND_TTL {
                return v.clone();
            }
        }
    }
    let v = find();
    *FOUND.lock().unwrap() = Some((Instant::now(), v.clone()));
    v
}

fn config_path() -> PathBuf {
    crate::engine::data_dir().join("wsjtx-run.json")
}

fn load_config() -> RunConfig {
    std::fs::read(config_path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn save_config(c: &RunConfig) -> Result<(), String> {
    let p = config_path();
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(&p, serde_json::to_vec_pretty(c).unwrap()).map_err(|e| e.to_string())
}

// ── zoeken ─────────────────────────────────────────────────────────────────

#[cfg(windows)]
const EXE_NAMES: &[&str] = &["wsjtx.exe", "WS.exe", "ws.exe"];
#[cfg(not(windows))]
const EXE_NAMES: &[&str] = &["wsjtx", "ws", "WS"];

fn kind_of(p: &Path) -> String {
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    match stem.as_str() {
        "wsjtx" => "WSJT-X".into(),
        "ws" => "WS".into(),
        _ => p.file_name().and_then(|s| s.to_str()).unwrap_or("?").to_string(),
    }
}

fn exe_in(dir: &Path) -> Vec<PathBuf> {
    let mut out = vec![];
    for sub in ["", "bin"] {
        let d = if sub.is_empty() { dir.to_path_buf() } else { dir.join(sub) };
        for n in EXE_NAMES {
            let p = d.join(n);
            if p.is_file() && !out.iter().any(|q: &PathBuf| same(q, &p)) {
                out.push(p);
            }
        }
    }
    out
}

fn same(a: &Path, b: &Path) -> bool {
    let ca = a.canonicalize().unwrap_or_else(|_| a.to_path_buf());
    let cb = b.canonicalize().unwrap_or_else(|_| b.to_path_buf());
    ca.to_string_lossy().to_lowercase() == cb.to_string_lossy().to_lowercase()
}

/// Waarde uit een `reg query`-regel: "    Naam    REG_SZ    waarde".
#[cfg_attr(not(windows), allow(dead_code))]
fn reg_value(line: &str, key: &str) -> Option<String> {
    let t = line.trim();
    let rest = t.strip_prefix(key)?;
    if !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let rest = rest.trim_start();
    let rest = rest.strip_prefix("REG_EXPAND_SZ").or_else(|| rest.strip_prefix("REG_SZ"))?;
    Some(rest.trim().to_string())
}

/// Map uit DisplayIcon/UninstallString: aanhalingstekens en ",0" weg, de map van het bestand.
#[cfg_attr(not(windows), allow(dead_code))]
fn dir_of_reg_path(v: &str) -> Option<PathBuf> {
    let v = v.trim();
    let v = if let Some(r) = v.strip_prefix('"') { r.split('"').next().unwrap_or(r) } else { v.split(',').next().unwrap_or(v) };
    let v = v.trim();
    // met tekst werken: ook '\\' als scheidingsteken, waar de code ook draait
    let last = v.rsplit(['\\', '/']).next().unwrap_or(v);
    if last.contains('.') {
        let cut = v.len() - last.len();
        Some(PathBuf::from(v[..cut].trim_end_matches(['\\', '/'])))
    } else {
        Some(PathBuf::from(v))
    }
}

#[cfg(windows)]
fn registry_installs() -> Vec<(PathBuf, String)> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut out = vec![];
    let roots = [
        r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        r"HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
    ];
    for root in roots {
        let Ok(o) = Command::new("reg").args(["query", root, "/s"]).creation_flags(CREATE_NO_WINDOW).output() else { continue };
        let text = String::from_utf8_lossy(&o.stdout);
        // blokken per sleutel: naam, versie en alle plekken die naar de map kunnen wijzen
        let mut name = String::new();
        let mut ver = String::new();
        let mut dirs: Vec<PathBuf> = vec![];
        let mut flush = |name: &mut String, ver: &mut String, dirs: &mut Vec<PathBuf>| {
            let n = name.to_lowercase();
            if n.contains("wsjt") || n == "ws" || n.starts_with("ws ") || n.starts_with("ws-") {
                let label = if ver.is_empty() || name.contains(ver.as_str()) { name.clone() } else { format!("{name} {ver}") };
                for d in dirs.iter() {
                    out.push((d.clone(), label.clone()));
                }
            }
            name.clear();
            ver.clear();
            dirs.clear();
        };
        for line in text.lines() {
            if line.starts_with("HKEY_") {
                flush(&mut name, &mut ver, &mut dirs);
                continue;
            }
            if let Some(v) = reg_value(line, "DisplayName") {
                name = v;
            } else if let Some(v) = reg_value(line, "DisplayVersion") {
                ver = v;
            } else if let Some(v) = reg_value(line, "InstallLocation") {
                if !v.is_empty() {
                    dirs.push(PathBuf::from(v.trim_matches('"')));
                }
            } else if let Some(v) = reg_value(line, "DisplayIcon").or_else(|| reg_value(line, "UninstallString")) {
                if let Some(d) = dir_of_reg_path(&v) {
                    dirs.push(d);
                }
            }
        }
        flush(&mut name, &mut ver, &mut dirs);
    }
    out
}

/// Submappen waarvan de naam op WSJT-X/WS lijkt (C:\WSJT\*, Program Files\wsjtx*, …).
#[cfg_attr(not(windows), allow(dead_code))]
fn likely_subdirs(base: &Path, any: bool) -> Vec<PathBuf> {
    let Ok(rd) = std::fs::read_dir(base) else { return vec![] };
    rd.flatten()
        .filter(|e| e.path().is_dir())
        .filter(|e| {
            let n = e.file_name().to_string_lossy().to_lowercase();
            any || n.starts_with("wsjt") || n == "ws" || n.starts_with("ws-") || n.starts_with("ws ") || n.starts_with("ws_")
        })
        .map(|e| e.path())
        .collect()
}

/// Alle gevonden installaties, de gekozen eerst.
pub fn find() -> Vec<Install> {
    let mut found: Vec<Install> = vec![];
    let mut add = |p: PathBuf, label: String| {
        if !found.iter().any(|i| same(Path::new(&i.path), &p)) {
            found.push(Install { kind: kind_of(&p), path: p.to_string_lossy().into_owned(), label });
        }
    };
    #[cfg(windows)]
    {
        for (dir, label) in registry_installs() {
            for p in exe_in(&dir) {
                add(p, label.clone());
            }
        }
        let mut dirs: Vec<PathBuf> = vec![r"C:\WSJT\wsjtx".into(), r"C:\WSJT\WSJTX".into(), r"C:\WSJTX".into(), r"C:\WSJT-X".into(), r"C:\WSJT\WS".into(), r"C:\WS".into()];
        for var in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Some(base) = std::env::var_os(var) {
                let base = PathBuf::from(base);
                for n in ["wsjtx", "WSJT-X", "WSJT\\wsjtx", "WS", "WSJT\\WS"] {
                    dirs.push(base.join(n));
                }
                if var == "LOCALAPPDATA" {
                    dirs.push(base.join("Programs").join("wsjtx"));
                }
            }
        }
        // alle submappen van C:\WSJT, en mappen die op wsjt/WS lijken in C:\ en Program Files
        dirs.extend(likely_subdirs(Path::new(r"C:\WSJT"), true));
        dirs.extend(likely_subdirs(Path::new(r"C:\"), false));
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(base) = std::env::var_os(var) {
                let base = PathBuf::from(base);
                for d in likely_subdirs(&base, false) {
                    dirs.extend(likely_subdirs(&d, true));
                    dirs.push(d);
                }
            }
        }
        for d in dirs {
            for p in exe_in(&d) {
                add(p, String::new());
            }
        }
    }
    #[cfg(not(windows))]
    {
        let mut dirs: Vec<PathBuf> = vec!["/usr/bin".into(), "/usr/local/bin".into(), "/opt/wsjtx/bin".into(), "/opt/WS/bin".into()];
        if let Some(h) = std::env::var_os("HOME") {
            dirs.push(PathBuf::from(h).join(".local/bin"));
        }
        for d in dirs {
            for p in exe_in(&d) {
                add(p, String::new());
            }
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        for d in std::env::split_paths(&path) {
            for p in exe_in(&d) {
                add(p, String::new());
            }
        }
    }
    found
}

fn chosen(cfg: &RunConfig, installs: &[Install]) -> Option<PathBuf> {
    if !cfg.path.trim().is_empty() {
        let p = PathBuf::from(cfg.path.trim());
        return p.is_file().then_some(p);
    }
    installs.first().map(|i| PathBuf::from(&i.path))
}

// ── ini-bestand ────────────────────────────────────────────────────────────

/// Naam waaronder WSJT-X zijn bestanden bewaart. Voor WS is dat nog niet
/// bevestigd; we nemen dezelfde opbouw met de programmanaam aan.
fn app_name(exe: Option<&Path>) -> String {
    match exe.map(kind_of).as_deref() {
        Some("WS") => "WS".into(),
        _ => "WSJT-X".into(),
    }
}

pub fn ini_path(exe: Option<&Path>) -> PathBuf {
    let app = app_name(exe);
    let name = format!("{app} - {RIG_NAME}");
    #[cfg(windows)]
    {
        let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default();
        base.join(&name).join(format!("{name}.ini"))
    }
    #[cfg(not(windows))]
    {
        let base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .unwrap_or_default();
        base.join(format!("{name}.ini"))
    }
}

/// Het gewone ini-bestand van de gebruiker, als startpunt voor de eerste keer.
fn template_path(exe: Option<&Path>) -> PathBuf {
    let app = app_name(exe);
    #[cfg(windows)]
    {
        let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default();
        base.join(&app).join(format!("{app}.ini"))
    }
    #[cfg(not(windows))]
    {
        let base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .unwrap_or_default();
        base.join(format!("{app}.ini"))
    }
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StartArgs {
    pub call: String,
    pub grid: String,
    pub tci_port: u16,
    pub udp_port: u16,
}

/// Waarden zoals WSJT-X 3.2 ze zelf schrijft (overgenomen uit een werkend ini-bestand).
fn managed_keys(a: &StartArgs) -> Vec<(&'static str, String)> {
    vec![
        ("MyCall", a.call.clone()),
        ("MyGrid", a.grid.clone()),
        ("Rig", "TCI Client RX1".into()),
        ("CATTCIPort", format!("127.0.0.1:{}", a.tci_port)),
        ("TCIAudio", "true".into()),
        ("SoundInName", "TCI audio".into()),
        ("AudioInputChannel", "TCI audio".into()),
        ("SoundOutName", "TCI audio".into()),
        ("AudioOutputChannel", "TCI audio".into()),
        ("PTTMethod", r"@Variant(\0\0\0\x7f\0\0\0\x1eTransceiverFactory::PTTMethod\0\0\0\0\xfPTT_method_CAT\0)".into()),
        ("DataMode", r"@Variant(\0\0\0\x7f\0\0\0\x18\x43onfiguration::DataMode\0\0\0\0\xf\x64\x61ta_mode_data\0)".into()),
        ("SplitMode", r"@Variant(\0\0\0\x7f\0\0\0\x1eTransceiverFactory::SplitMode\0\0\0\0\x10split_mode_none\0)".into()),
        ("UDPServer", "127.0.0.1".into()),
        ("UDPServerPort", a.udp_port.to_string()),
        ("AcceptUDPRequests", "true".into()),
    ]
}

/// Zet sleutels in een sectie van een (Qt-)ini-tekst; de rest blijft letterlijk staan.
pub fn set_ini_keys(text: &str, section: &str, keys: &[(&str, String)]) -> String {
    let head = format!("[{section}]");
    let mut lines: Vec<String> = text.lines().map(|l| l.to_string()).collect();
    let start = match lines.iter().position(|l| l.trim() == head) {
        Some(i) => i,
        None => {
            if lines.last().is_some_and(|l| !l.trim().is_empty()) {
                lines.push(String::new());
            }
            lines.push(head.clone());
            lines.len() - 1
        }
    };
    let mut end = lines[start + 1..].iter().position(|l| l.trim_start().starts_with('[')).map(|i| start + 1 + i).unwrap_or(lines.len());
    for (k, v) in keys {
        let prefix = format!("{k}=");
        match lines[start + 1..end].iter().position(|l| l.starts_with(&prefix)) {
            Some(i) => lines[start + 1 + i] = format!("{k}={v}"),
            None => {
                // vóór de lege regel(s) aan het eind van de sectie
                let mut at = end;
                while at > start + 1 && lines[at - 1].trim().is_empty() {
                    at -= 1;
                }
                lines.insert(at, format!("{k}={v}"));
                end += 1;
            }
        }
    }
    let mut out = lines.join("\n");
    out.push('\n');
    out
}

fn prepare_ini(exe: &Path, a: &StartArgs) -> Result<PathBuf, String> {
    let ini = ini_path(Some(exe));
    if let Some(d) = ini.parent() {
        std::fs::create_dir_all(d).map_err(|e| tr!("map {}: {e}", "folder {}: {e}", "Ordner {}: {e}"; d.display()))?;
    }
    let text = if ini.is_file() {
        std::fs::read_to_string(&ini).map_err(|e| format!("{}: {e}", ini.display()))?
    } else {
        // eerste keer: jouw gewone instellingen als beginpunt
        std::fs::read_to_string(template_path(Some(exe))).unwrap_or_default()
    };
    let new = set_ini_keys(&text, "Configuration", &managed_keys(a));
    // WSJT-X schrijft bij afsluiten Windows-regeleinden; die aanhouden
    let new = if cfg!(windows) { new.replace('\n', "\r\n").replace("\r\r\n", "\r\n") } else { new };
    std::fs::write(&ini, new).map_err(|e| format!("{}: {e}", ini.display()))?;
    Ok(ini)
}

// ── starten/stoppen ────────────────────────────────────────────────────────

fn running_pid() -> Option<u32> {
    let mut g = CHILD.lock().unwrap();
    let c = g.as_mut()?;
    match c.try_wait() {
        Ok(None) => Some(c.id()),
        Ok(Some(status)) => {
            *LAST_EXIT.lock().unwrap() = Some(tr!("WSJT-X is gestopt ({status}).", "WSJT-X has stopped ({status}).", "WSJT-X wurde beendet ({status})."));
            *g = None;
            None
        }
        Err(_) => None,
    }
}

#[tauri::command]
pub async fn wsjtx_run_status(rescan: Option<bool>) -> Result<RunStatus, String> {
    tauri::async_runtime::spawn_blocking(move || run_status(rescan.unwrap_or(false))).await.map_err(|e| e.to_string())
}

fn run_status(rescan: bool) -> RunStatus {
    let config = load_config();
    let installs = find_cached(rescan);
    let exe = chosen(&config, &installs);
    let ini = ini_path(exe.as_deref());
    RunStatus {
        running: running_pid().is_some(),
        pid: running_pid(),
        path: exe.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
        ini_exists: ini.is_file(),
        ini_path: ini.to_string_lossy().into_owned(),
        config,
        installs,
        last_exit: LAST_EXIT.lock().unwrap().clone(),
    }
}

#[tauri::command]
pub fn wsjtx_run_config(config: RunConfig) -> Result<(), String> {
    if !config.path.trim().is_empty() && !Path::new(config.path.trim()).is_file() {
        return Err(tr!("{} bestaat niet", "{} does not exist", "{} existiert nicht"; config.path.trim()));
    }
    save_config(&config)
}

#[tauri::command]
pub async fn wsjtx_start(args: StartArgs) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || start(args)).await.map_err(|e| e.to_string())?
}

fn start(args: StartArgs) -> Result<u32, String> {
    if let Some(pid) = running_pid() {
        return Ok(pid);
    }
    if args.call.trim().is_empty() {
        return Err(tr!("Vul eerst je roepnaam in (Instellingen → Station).", "Enter your callsign first (Settings → Station).", "Zuerst das Rufzeichen eintragen (Einstellungen → Station)."));
    }
    let cfg = load_config();
    let exe = chosen(&cfg, &find_cached(false)).ok_or_else(|| tr!("WSJT-X niet gevonden. Kies het programma (wsjtx.exe) bij 'pad'.", "WSJT-X not found. Choose the program (wsjtx.exe) under 'path'.", "WSJT-X nicht gefunden. Programm (wsjtx.exe) unter 'Pfad' wählen."))?;
    prepare_ini(&exe, &args)?;
    let mut cmd = Command::new(&exe);
    cmd.arg(format!("--rig-name={RIG_NAME}"));
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    let child = cmd.spawn().map_err(|e| tr!("{} kon niet starten: {e}", "{} could not start: {e}", "{} konnte nicht starten: {e}"; exe.display()))?;
    let pid = child.id();
    *LAST_EXIT.lock().unwrap() = None;
    *CHILD.lock().unwrap() = Some(child);
    Ok(pid)
}

/// Netjes afsluiten (WSJT-X bewaart dan zijn instellingen), anders na 6 s hard.
pub fn stop() {
    let Some(mut child) = CHILD.lock().unwrap().take() else { return };
    let pid = child.id();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        // zonder /F: WM_CLOSE, zoals op het kruisje klikken
        let _ = Command::new("taskkill").args(["/PID", &pid.to_string()]).creation_flags(CREATE_NO_WINDOW).status();
    }
    #[cfg(not(windows))]
    unsafe {
        libc::kill(pid as i32, libc::SIGTERM);
    }
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(6) {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[tauri::command]
pub async fn wsjtx_stop() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(stop).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "[Common]\nMode=FT8\n\n[Configuration]\nMyCall=\nMyGrid=\nRig=None\nTCIAudio=false\nCATTCIPort=\nUDPServerPort=2237\n\n[WideGraph]\nPlotZero=-11\n";

    fn args() -> StartArgs {
        StartArgs { call: "PE5JW".into(), grid: "JO32kf".into(), tci_port: 40001, udp_port: 2237 }
    }

    #[test]
    fn ini_sleutels_vervangen_en_toevoegen() {
        let out = set_ini_keys(SAMPLE, "Configuration", &managed_keys(&args()));
        assert!(out.contains("MyCall=PE5JW\n"));
        assert!(out.contains("MyGrid=JO32kf\n"));
        assert!(out.contains("Rig=TCI Client RX1\n"));
        assert!(out.contains("CATTCIPort=127.0.0.1:40001\n"));
        assert!(out.contains("TCIAudio=true\n"));
        assert!(out.contains("PTT_method_CAT"));
        // andere secties onaangeroerd, nieuwe sleutels binnen [Configuration]
        assert!(out.contains("[Common]\nMode=FT8\n"));
        let conf = out.find("[Configuration]").unwrap();
        let wide = out.find("[WideGraph]").unwrap();
        let snd = out.find("SoundInName=TCI audio").unwrap();
        assert!(conf < snd && snd < wide, "{out}");
        assert!(out.contains("[WideGraph]\nPlotZero=-11\n"));
        // geen dubbele sleutels
        assert_eq!(out.matches("Rig=").count(), 1);
        // nog een keer toepassen verandert niets
        assert_eq!(set_ini_keys(&out, "Configuration", &managed_keys(&args())), out);
    }

    #[test]
    fn ini_zonder_sectie() {
        let out = set_ini_keys("", "Configuration", &managed_keys(&args()));
        assert!(out.starts_with("[Configuration]\nMyCall=PE5JW\n"));
        let out2 = set_ini_keys("[General]\nX=1\n", "Configuration", &[("A", "1".into())]);
        assert_eq!(out2, "[General]\nX=1\n\n[Configuration]\nA=1\n");
    }

    #[test]
    fn registerregels() {
        assert_eq!(reg_value("    DisplayName    REG_SZ    WSJT-X v3.2.0-rc1", "DisplayName").as_deref(), Some("WSJT-X v3.2.0-rc1"));
        assert_eq!(reg_value("    DisplayIcon    REG_EXPAND_SZ    C:\\WSJT\\wsjtx\\bin\\wsjtx.exe,0", "DisplayIcon").as_deref(), Some("C:\\WSJT\\wsjtx\\bin\\wsjtx.exe,0"));
        assert_eq!(reg_value("    DisplayNameX    REG_SZ    x", "DisplayName"), None);
        let d = dir_of_reg_path("\"C:\\WSJT\\wsjtx\\uninstall.exe\" /S").unwrap();
        assert!(d.to_string_lossy().ends_with("wsjtx"), "{d:?}");
        let d = dir_of_reg_path("C:\\WSJT\\wsjtx\\bin\\wsjtx.exe,0").unwrap();
        assert!(d.to_string_lossy().ends_with("bin"), "{d:?}");
    }

    #[test]
    fn soort_herkennen() {
        assert_eq!(kind_of(Path::new("/x/bin/wsjtx")), "WSJT-X");
        assert_eq!(kind_of(Path::new("/x/bin/WS")), "WS");
        assert!(ini_path(Some(Path::new("/x/wsjtx"))).to_string_lossy().contains("WSJT-X - BoltStation"));
    }
}

//! Beheer van het station-engine proces.
//!
//! Zoekvolgorde configuratie (eerste die bestaat wint):
//!   1. env BOLTSTATION_ENGINE_URL   → externe engine, niets starten
//!   2. env BOLTSTATION_CONFIG       → pad naar engine.json
//!   3. <exe-map>/../config/engine.json   (installatie-indeling)
//!   4. <exe-map>/config/engine.json
//! Engine-binary: env BOLTSTATION_ENGINE_BIN, anders
//!   <exe-map>/../engine/publish/StationEngine[.exe]

use serde::{Deserialize, Serialize};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

#[derive(Deserialize)]
struct ConfigFile {
    port: Option<u16>,
    bind: Option<String>,
    #[serde(rename = "nativeAudioOutput")]
    native_audio_output: Option<bool>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    pub base_url: String,
    /// true als BoltStation de engine zelf gestart heeft
    pub managed: bool,
    /// true als het proces nog leeft (alleen zinvol als managed)
    pub running: bool,
    pub binary: Option<String>,
    pub error: Option<String>,
    /// exit-code als de engine (onverwacht) gestopt is
    pub exit_code: Option<i32>,
    /// iets anders luistert al op de poort; BoltStation gebruikt dat dan
    pub port_taken_by_other: bool,
    /// pad naar de console-uitvoer van de engine
    pub console_log: Option<String>,
    /// laatste regels van die uitvoer
    pub console_tail: Vec<String>,
    /// laatste keer dat de engine tijdens het werk vanzelf stopte
    pub crash: Option<Crash>,
}

/// De engine stopte terwijl hij al draaide (zie watchdog.rs).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Crash {
    /// tijdstip, ms sinds 1970
    pub at: u64,
    pub exit_code: Option<i32>,
    /// true: vanzelf herstart; false: te vaak gestopt, niet meer herstart
    pub restarted: bool,
    /// radio die weer verbonden is, of None als er geen verbonden was of het niet lukte
    pub radio: Option<String>,
    /// er was een radio verbonden, maar opnieuw verbinden lukte niet
    pub radio_lost: bool,
    /// bewaarde console-uitvoer van de gestopte engine
    pub log: Option<String>,
}

pub struct Engine {
    port: u16,
    bind: String,
    native_audio: bool,
    external_url: Option<String>,
    binary: Option<PathBuf>,
    /// map met de gebouwde interface (index.html); de engine serveert die dan zelf
    webroot: Option<PathBuf>,
    child: Option<Child>,
    last_error: Option<String>,
    exit_code: Option<i32>,
    port_taken_by_other: bool,
    console_log: PathBuf,
    /// poort uit engine.json (of 4040)
    configured_port: u16,
    port_retry_done: bool,
    /// heeft sinds de start antwoord gegeven; daarna is stoppen een crash
    pub ready: bool,
    pub crash: Option<Crash>,
}

const DEFAULT_PORT: u16 = 4040;
const CRASH_LOG: &str = "engine-gestopt-";
const KEEP_CRASH_LOGS: usize = 5;

/// Alle data van BoltStation (app én engine) staat in <installatiemap>/data:
/// naast de map met BoltStation(.exe). Niets in het gebruikersprofiel.
pub fn data_dir() -> PathBuf {
    let d = std::env::var_os("BOLTSTATION_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| exe_dir().join("..").join("data"));
    let _ = std::fs::create_dir_all(&d);
    d.canonicalize().map(strip_verbatim).unwrap_or(d)
}

pub fn exe_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| PathBuf::from("."))
}

fn engine_file_name() -> &'static str {
    if cfg!(windows) { "StationEngine.exe" } else { "StationEngine" }
}

impl Engine {
    pub fn from_environment() -> Self {
        let dir = exe_dir();
        let config_path = std::env::var_os("BOLTSTATION_CONFIG")
            .map(PathBuf::from)
            .or_else(|| {
                [dir.join("../config/engine.json"), dir.join("config/engine.json")]
                    .into_iter()
                    .find(|p| p.is_file())
            });
        let cfg: Option<ConfigFile> = config_path
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str(&s).ok());

        let binary = std::env::var_os("BOLTSTATION_ENGINE_BIN")
            .map(PathBuf::from)
            .or_else(|| {
                let p = dir.join("../engine/publish").join(engine_file_name());
                p.is_file().then_some(p)
            });

        let webroot = std::env::var_os("BOLTSTATION_WEBROOT")
            .map(PathBuf::from)
            .or_else(|| Some(dir.join("dist")))
            .filter(|p| p.join("index.html").is_file())
            .and_then(|p| p.canonicalize().ok())
            .map(strip_verbatim);

        Engine {
            webroot,
            port: cfg.as_ref().and_then(|c| c.port).unwrap_or(DEFAULT_PORT),
            configured_port: cfg.as_ref().and_then(|c| c.port).unwrap_or(DEFAULT_PORT),
            port_retry_done: false,
            ready: false,
            crash: None,
            bind: cfg.as_ref().and_then(|c| c.bind.clone()).unwrap_or_else(|| "loopback".into()),
            native_audio: cfg.as_ref().and_then(|c| c.native_audio_output).unwrap_or(true),
            external_url: std::env::var("BOLTSTATION_ENGINE_URL").ok().filter(|s| !s.is_empty()),
            binary,
            child: None,
            last_error: None,
            exit_code: None,
            port_taken_by_other: false,
            console_log: {
                let logs = data_dir().join("logs");
                if std::fs::create_dir_all(&logs).is_ok() { logs } else { std::env::temp_dir() }
            }
            .join("engine-console.log"),
        }
    }

    fn port_in_use(&self) -> bool {
        let addr: SocketAddr = ([127, 0, 0, 1], self.port).into();
        TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
    }

    /// Kiest een poort die de engine echt kan openen. Windows reserveert na een
    /// herstart wisselende poortblokken (Hyper-V/WSL/Docker); een poort daarin
    /// geeft "toegang geweigerd" (10013), ook al gebruikt niemand hem.
    /// Volgorde: ingestelde poort, eerder gekozen poort, daarna een vrije van het OS.
    /// Een uitwijkpoort wordt onthouden, zodat het adres (en daarmee de opgeslagen
    /// interface-instellingen) zo veel mogelijk gelijk blijft.
    fn choose_port(&mut self, avoid: Option<u16>) {
        let remembered = std::fs::read_to_string(port_file())
            .ok()
            .and_then(|s| s.trim().parse::<u16>().ok());
        let candidates = [Some(self.configured_port), remembered];
        for p in candidates.into_iter().flatten() {
            if Some(p) != avoid && can_bind(p) {
                self.set_port(p);
                return;
            }
        }
        if let Ok(l) = std::net::TcpListener::bind(("127.0.0.1", 0)) {
            if let Ok(a) = l.local_addr() {
                drop(l);
                self.set_port(a.port());
            }
        }
    }

    fn set_port(&mut self, p: u16) {
        self.port = p;
        if p == self.configured_port {
            let _ = std::fs::remove_file(port_file());
        } else {
            let _ = std::fs::write(port_file(), p.to_string());
        }
    }

    /// Engine stopte omdat hij zijn poort niet kon openen: één keer op een andere poort.
    pub fn retry_on_other_port_if_bind_failed(&mut self) -> bool {
        if self.port_retry_done || self.external_url.is_some() {
            return false;
        }
        let log = std::fs::read_to_string(&self.console_log).unwrap_or_default();
        let bind_failed = log.contains("SocketException (10013)")
            || log.contains("SocketException (10048)")
            || log.contains("Address already in use")
            || (log.contains("Permission denied") && log.contains("Bind"));
        if !bind_failed {
            return false;
        }
        self.port_retry_done = true;
        let bad = self.port;
        self.stop();
        self.choose_port(Some(bad));
        if self.port == bad {
            return false;
        }
        self.start().is_ok()
    }

    pub fn start(&mut self) -> Result<(), String> {
        self.last_error = None;
        self.exit_code = None;
        self.port_taken_by_other = false;
        self.ready = false;
        if self.external_url.is_some() {
            return Ok(()); // externe engine gebruiken
        }
        if self.port_in_use() {
            if http_status(self.port, "/api/state") == Some(200) {
                self.port_taken_by_other = true; // er draait al een engine: die gebruiken
                return Ok(());
            }
            // iets anders zit op deze poort: uitwijken
            let taken = self.port;
            self.choose_port(Some(taken));
        } else if !can_bind(self.port) {
            self.choose_port(None);
        }
        let Some(bin) = self.binary.clone() else {
            let msg = tr!(
                "engine niet gevonden (verwacht ../engine/publish/{}); zet BOLTSTATION_ENGINE_BIN",
                "engine not found (expected ../engine/publish/{}); set BOLTSTATION_ENGINE_BIN",
                "Engine nicht gefunden (erwartet ../engine/publish/{}); BOLTSTATION_ENGINE_BIN setzen";
                engine_file_name()
            );
            self.last_error = Some(msg.clone());
            return Err(msg);
        };
        let mut cmd = Command::new(&bin);
        // Webtoegang vraagt "--bind lan"; met een HTTPS-poort blijft de HTTP-poort toch alleen op loopback.
        let web_on = crate::web::load().enabled;
        let bind = if web_on { "lan" } else { self.bind.as_str() };
        cmd.arg("--port").arg(self.port.to_string())
            .arg("--bind").arg(bind)
            .arg("--native-audio-output").arg(if self.native_audio { "true" } else { "false" });
        // Geen ZEUS_*-variabelen doorgeven: die kunnen de datamappen van de
        // engine terugzetten naar die van een Zeus-installatie.
        for (key, _) in std::env::vars_os() {
            if key.to_string_lossy().to_ascii_uppercase().starts_with("ZEUS_") {
                cmd.env_remove(&key);
            }
        }
        // Engine-data (instellingen, logboek, logs) in dezelfde data-map.
        cmd.env("BOLTSTATION_DATA_DIR", data_dir());
        // Alleen voor de crashtest in CI: niet eerst minutenlang FFT-plannen berekenen.
        if std::env::var("BOLTSTATION_CRASHTEST").is_ok_and(|v| v == "1") {
            cmd.env("ZEUS_WISDOM_SKIP", "1");
        }
        if let Some(w) = &self.webroot {
            cmd.arg("--webroot").arg(w);
        }
        // Webtoegang: HTTPS-poort op het LAN (de gewone HTTP-poort blijft loopback).
        let web = crate::web::load();
        if web.enabled {
            // De engine eist ook --product-lan-https-port, een ánder poortnummer. Daar luistert
            // de engine zelf niet op; het komt alleen in de adreslijst van /capabilities.
            let product = if web.https_port < 65535 { web.https_port + 1 } else { web.https_port - 1 };
            cmd.arg("--lan-https-port").arg(web.https_port.to_string())
                .arg("--product-lan-https-port").arg(product.to_string());
        }
        if web.enabled && !web.extra_names.is_empty() {
            cmd.env("BOLTSTATION_CERT_NAMES", web.extra_names.join(","));
        } else {
            cmd.env_remove("BOLTSTATION_CERT_NAMES");
        }
        if web.enabled && !web.code.is_empty() {
            cmd.env("BOLTSTATION_WEB_CODE", &web.code);
        } else {
            cmd.env_remove("BOLTSTATION_WEB_CODE");
        }
        if let Some(dir) = bin.parent() {
            cmd.current_dir(dir);
        }
        // Console-uitvoer van de engine naar een bestand, voor als hij niet opstart.
        if let Ok(f) = std::fs::File::create(&self.console_log) {
            if let Ok(f2) = f.try_clone() {
                cmd.stdout(Stdio::from(f)).stderr(Stdio::from(f2));
            }
        }
        cmd.stdin(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(target_os = "linux")]
        {
            // Engine krijgt SIGTERM zodra BoltStation verdwijnt, ook bij een crash.
            use std::os::unix::process::CommandExt;
            unsafe {
                cmd.pre_exec(|| {
                    if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM) != 0 {
                        return Err(std::io::Error::last_os_error());
                    }
                    Ok(())
                });
            }
        }
        match cmd.spawn() {
            Ok(child) => {
                #[cfg(windows)]
                kill_on_close::attach(&child);
                self.child = Some(child);
                Ok(())
            }
            Err(e) => {
                let msg = tr!("kan {} niet starten: {e}", "cannot start {}: {e}", "{} kann nicht gestartet werden: {e}"; bin.display());
                self.last_error = Some(msg.clone());
                Err(msg)
            }
        }
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    /// Oudere/ongepatchte engine kent --webroot niet: zonder opnieuw starten.
    /// Geeft true als er herstart is.
    pub fn retry_without_webroot_if_unsupported(&mut self) -> bool {
        if self.webroot.is_none() {
            return false;
        }
        let log = std::fs::read_to_string(&self.console_log).unwrap_or_default();
        if !log.contains("unknown argument '--webroot'") {
            return false;
        }
        self.webroot = None;
        self.stop();
        self.start().is_ok()
    }

    /// Versie van de geïnstalleerde interface: wijzigingstijd van dist/index.html.
    pub fn ui_version(&self) -> String {
        self.webroot
            .as_ref()
            .and_then(|w| std::fs::metadata(w.join("index.html")).ok())
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs().to_string())
            .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_string())
    }

    pub fn has_webroot(&self) -> bool {
        self.webroot.is_some() && self.external_url.is_none()
    }

    pub fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    /// Exit-code als de engine vanzelf gestopt is terwijl hij al draaide.
    pub fn crashed(&mut self) -> Option<i32> {
        if !self.ready {
            return None; // nog aan het starten: engine_ready regelt de bekende oorzaken
        }
        match self.child.as_mut()?.try_wait() {
            Ok(Some(status)) => Some(status.code().unwrap_or(-1)),
            _ => None,
        }
    }

    pub fn managed(&self) -> bool {
        self.child.is_some()
    }

    /// Kan de engine zijn poort weer openen? Alleen dan blijven de vensters en Not1MM hem vinden.
    pub fn port_free(&self) -> bool {
        !self.port_in_use() && can_bind(self.port)
    }

    /// Console-uitvoer van een gestopte engine bewaren; een nieuwe start overschrijft hem.
    pub fn keep_console_log(&self, at: u64) -> Option<PathBuf> {
        let dir = self.console_log.parent()?;
        let to = dir.join(format!("{CRASH_LOG}{at}.log"));
        std::fs::copy(&self.console_log, &to).ok()?;
        let mut old: Vec<PathBuf> = std::fs::read_dir(dir)
            .ok()?
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with(CRASH_LOG)))
            .collect();
        old.sort();
        for p in old.iter().rev().skip(KEEP_CRASH_LOGS) {
            let _ = std::fs::remove_file(p);
        }
        Some(to)
    }

    pub fn info(&mut self) -> EngineInfo {
        let running = match self.child.as_mut() {
            Some(c) => match c.try_wait() {
                Ok(None) => true,
                Ok(Some(status)) => {
                    self.exit_code = Some(status.code().unwrap_or(-1));
                    false
                }
                Err(_) => false,
            },
            None => false,
        };
        let console_tail = std::fs::read_to_string(&self.console_log)
            .map(|t| {
                let lines: Vec<String> = t.lines().map(str::to_owned).collect();
                lines[lines.len().saturating_sub(40)..].to_vec()
            })
            .unwrap_or_default();
        EngineInfo {
            base_url: self
                .external_url
                .clone()
                .unwrap_or_else(|| format!("http://127.0.0.1:{}", self.port)),
            managed: self.child.is_some(),
            running,
            binary: self.binary.as_ref().map(|p| p.display().to_string()),
            error: self.last_error.clone(),
            exit_code: self.exit_code,
            port_taken_by_other: self.port_taken_by_other,
            console_log: self.child.as_ref().map(|_| self.console_log.display().to_string()),
            console_tail,
            crash: self.crash.clone(),
        }
    }
}

/// Windows: engine in een job object met KILL_ON_JOB_CLOSE. Als BoltStation
/// stopt (ook bij een crash) sluit Windows de job-handle en stopt de engine mee.
#[cfg(windows)]
mod kill_on_close {
    use std::os::windows::io::AsRawHandle;
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::JobObjects::*;

    struct Job(HANDLE);
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}
    static JOB: OnceLock<Option<Job>> = OnceLock::new();

    fn job() -> Option<HANDLE> {
        JOB.get_or_init(|| unsafe {
            let h = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if h.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                h,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            Some(Job(h))
        })
        .as_ref()
        .map(|j| j.0)
    }

    pub fn attach(child: &std::process::Child) {
        if let Some(j) = job() {
            unsafe {
                AssignProcessToJobObject(j, child.as_raw_handle() as HANDLE);
            }
        }
    }
}

/// Windows: canonicalize() geeft \\?\C:\... terug; dat pad snapt de engine niet.
fn strip_verbatim(p: PathBuf) -> PathBuf {
    let s = p.display().to_string();
    match s.strip_prefix(r"\\?\") {
        Some(rest) => PathBuf::from(rest),
        None => p,
    }
}

fn port_file() -> PathBuf {
    data_dir().join("engine-port")
}

/// Kan deze poort op 127.0.0.1 geopend worden? (vrij én niet door Windows gereserveerd)
fn can_bind(port: u16) -> bool {
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

/// Minimale HTTP GET naar 127.0.0.1 zonder browser ertussen; geeft de statuscode.
pub fn http_status(port: u16, path: &str) -> Option<u16> {
    use std::io::{Read, Write};
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
    write!(s, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").ok()?;
    let mut head = [0u8; 32];
    let n = s.read(&mut head).ok()?;
    let line = std::str::from_utf8(&head[..n]).ok()?;
    line.split_whitespace().nth(1)?.parse().ok()
}

/// GET van een JSON-antwoord. HTTP/1.0: dan komt het antwoord in één stuk, zonder chunks.
pub fn http_get_json(port: u16, path: &str) -> Option<serde_json::Value> {
    use std::io::{Read, Write};
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
    write!(s, "GET {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\n\r\n").ok()?;
    let mut all = Vec::new();
    s.take(4 << 20).read_to_end(&mut all).ok()?;
    let body = all.windows(4).position(|w| w == b"\r\n\r\n")? + 4;
    if !all.starts_with(b"HTTP/1.1 200") && !all.starts_with(b"HTTP/1.0 200") {
        return None;
    }
    serde_json::from_slice(&all[body..]).ok()
}

/// Minimale HTTP POST (JSON) naar 127.0.0.1, zonder browser; geeft de statuscode.
/// Gebruikt voor de PTT-veiligheid (MOX uit) als de interface er niet meer is.
pub fn http_post_json(port: u16, path: &str, body: &str) -> Option<u16> {
    use std::io::{Read, Write};
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    write!(
        s,
        "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
    .ok()?;
    let mut head = [0u8; 32];
    let n = s.read(&mut head).ok()?;
    std::str::from_utf8(&head[..n]).ok()?.split_whitespace().nth(1)?.parse().ok()
}

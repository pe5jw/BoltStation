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
use std::process::{Child, Command};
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
}

pub struct Engine {
    port: u16,
    bind: String,
    native_audio: bool,
    external_url: Option<String>,
    binary: Option<PathBuf>,
    child: Option<Child>,
    last_error: Option<String>,
}

const DEFAULT_PORT: u16 = 4040;

fn exe_dir() -> PathBuf {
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

        Engine {
            port: cfg.as_ref().and_then(|c| c.port).unwrap_or(DEFAULT_PORT),
            bind: cfg.as_ref().and_then(|c| c.bind.clone()).unwrap_or_else(|| "loopback".into()),
            native_audio: cfg.as_ref().and_then(|c| c.native_audio_output).unwrap_or(true),
            external_url: std::env::var("BOLTSTATION_ENGINE_URL").ok().filter(|s| !s.is_empty()),
            binary,
            child: None,
            last_error: None,
        }
    }

    fn port_in_use(&self) -> bool {
        let addr: SocketAddr = ([127, 0, 0, 1], self.port).into();
        TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
    }

    pub fn start(&mut self) -> Result<(), String> {
        self.last_error = None;
        if self.external_url.is_some() || self.port_in_use() {
            return Ok(()); // externe of al draaiende engine gebruiken
        }
        let Some(bin) = self.binary.clone() else {
            let msg = format!(
                "engine niet gevonden (verwacht ../engine/publish/{}); zet BOLTSTATION_ENGINE_BIN",
                engine_file_name()
            );
            self.last_error = Some(msg.clone());
            return Err(msg);
        };
        let mut cmd = Command::new(&bin);
        cmd.arg("--port").arg(self.port.to_string())
            .arg("--bind").arg(&self.bind)
            .arg("--native-audio-output").arg(if self.native_audio { "true" } else { "false" });
        if let Some(dir) = bin.parent() {
            cmd.current_dir(dir);
        }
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
                let msg = format!("kan {} niet starten: {e}", bin.display());
                self.last_error = Some(msg.clone());
                Err(msg)
            }
        }
    }

    pub fn stop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    pub fn info(&mut self) -> EngineInfo {
        let running = match self.child.as_mut() {
            Some(c) => matches!(c.try_wait(), Ok(None)),
            None => false,
        };
        EngineInfo {
            base_url: self
                .external_url
                .clone()
                .unwrap_or_else(|| format!("http://127.0.0.1:{}", self.port)),
            managed: self.child.is_some(),
            running,
            binary: self.binary.as_ref().map(|p| p.display().to_string()),
            error: self.last_error.clone(),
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

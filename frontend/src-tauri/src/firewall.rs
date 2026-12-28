//! Knop "alle poorten openzetten": Windows-firewall voor alle programma's van de suite.
//! Het werk zit in scripts/firewall-suite.ps1 (ingebouwd, zodat er geen los bestand
//! nodig is). De status vraagt geen beheerrechten; openzetten wel, dan vraagt
//! Windows de gebruiker om toestemming (UAC). Niets gebeurt zonder klik.

use serde::{Deserialize, Serialize};

#[cfg_attr(not(windows), allow(dead_code))]
const SCRIPT: &str = include_str!("../../../scripts/firewall-suite.ps1");

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Program {
    id: String,
    /// "open", "closed" of "blocked"
    state: String,
}

#[derive(Serialize, Deserialize, Debug, Default)]
pub struct SuiteFirewall {
    /// false buiten Windows
    #[serde(default)]
    supported: bool,
    programs: Vec<Program>,
    /// de gebruiker gaf Windows geen toestemming
    #[serde(default)]
    canceled: bool,
}

/// Het script als blok met parameters, voor `-EncodedCommand`.
#[cfg_attr(not(windows), allow(dead_code))]
fn command(dir: &str, open: bool) -> String {
    // commentaarregels weglaten: de opdrachtregel van Windows is begrensd (32767 tekens)
    let body: String = SCRIPT.lines().filter(|l| !l.trim_start().starts_with('#')).map(|l| format!("{}\n", l.trim())).collect();
    format!("& {{\n{body}}} -Dir '{}' -Json{}\n", dir.replace('\'', "''"), if open { "" } else { " -Status" })
}

#[cfg_attr(not(windows), allow(dead_code))]
fn parse(out: &str) -> Option<SuiteFirewall> {
    let line = out.lines().rev().find(|l| l.trim_start().starts_with('{'))?;
    let mut r: SuiteFirewall = serde_json::from_str(line.trim()).ok()?;
    r.supported = true;
    Some(r)
}

#[cfg(windows)]
fn run(open: bool) -> Result<SuiteFirewall, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let dir = crate::engine::exe_dir().join("..");
    let o = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand"])
        .arg(crate::wintime::encode_ps(&command(&dir.to_string_lossy(), open)))
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| tr!("PowerShell kon niet starten: {e}", "PowerShell could not start: {e}", "PowerShell konnte nicht starten: {e}"))?;
    parse(&String::from_utf8_lossy(&o.stdout)).ok_or_else(|| {
        let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
        tr!("De firewall kon niet gelezen worden. {}", "The firewall could not be read. {}", "Die Firewall konnte nicht gelesen werden. {}"; err)
    })
}

#[cfg(not(windows))]
fn run(_open: bool) -> Result<SuiteFirewall, String> {
    Ok(SuiteFirewall::default())
}

#[tauri::command]
pub async fn firewall_suite_status() -> Result<SuiteFirewall, String> {
    tauri::async_runtime::spawn_blocking(|| run(false)).await.map_err(|e| e.to_string())?
}

/// Regels toevoegen en blokkades weghalen; geeft de nieuwe stand terug.
#[tauri::command]
pub async fn firewall_suite_open() -> Result<SuiteFirewall, String> {
    tauri::async_runtime::spawn_blocking(|| run(true)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opdracht_past_en_is_veilig() {
        let c = command(r"C:\Radio's\BoltStation\frontend\..", true);
        assert!(c.contains(r"-Dir 'C:\Radio''s\BoltStation\frontend\..' -Json"));
        assert!(!c.contains("-Json -Status"));
        assert!(command("C:\\x", false).trim_end().ends_with("-Json -Status"));
        assert!(SCRIPT.is_ascii());
        // ruim onder de grens van CreateProcess (32767)
        assert!(crate::wintime::encode_ps(&c).len() < 30_000);
    }

    #[test]
    fn leest_uitvoer() {
        let r = parse("ruis\r\n{\"canceled\":false,\"programs\":[{\"id\":\"engine\",\"state\":\"open\"}]}\r\n").unwrap();
        assert!(r.supported && !r.canceled);
        assert_eq!(r.programs, vec![Program { id: "engine".into(), state: "open".into() }]);
        assert!(parse("fout").is_none());
    }
}

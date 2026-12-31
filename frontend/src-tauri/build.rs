use std::fs;

/// De eigen commando's: precies wat lib.rs in generate_handler! zet.
fn commands() -> Vec<&'static str> {
    let src = fs::read_to_string("src/lib.rs").expect("src/lib.rs");
    let list = src
        .split_once("generate_handler![")
        .and_then(|(_, r)| r.split_once(']'))
        .expect("generate_handler! niet gevonden in src/lib.rs")
        .0;
    list.split(',')
        .filter_map(|c| c.rsplit("::").next())
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .map(|c| &*c.to_string().leak())
        .collect()
}

/// Een commando zonder recht in capabilities/default.json bouwt gewoon, maar geeft pas
/// bij de gebruiker "not allowed by ACL" (zo werkte de firewall-knop niet). Liever hier stoppen.
fn check_capabilities(commands: &[&str]) {
    let caps = fs::read_to_string("capabilities/default.json").expect("capabilities/default.json");
    let missing: Vec<String> = commands
        .iter()
        .map(|c| format!("\"allow-{}\"", c.replace('_', "-")))
        .filter(|p| !caps.contains(p.as_str()))
        .collect();
    assert!(missing.is_empty(), "zet in capabilities/default.json: {}", missing.join(", "));
}

fn main() {
    println!("cargo:rerun-if-changed=src/lib.rs");
    println!("cargo:rerun-if-changed=capabilities");
    // Eigen commando's als permissies, zodat ze ook werken vanaf de interface
    // die de engine serveert (http://127.0.0.1:<poort>).
    let commands = commands();
    check_capabilities(&commands);
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands.leak())),
    )
    .expect("tauri build-config");
}

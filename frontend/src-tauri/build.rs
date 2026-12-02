fn main() {
    // Eigen commando's als permissies, zodat ze ook werken vanaf de interface
    // die de engine serveert (http://127.0.0.1:<poort>).
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&["engine_info", "engine_restart", "engine_ready", "open_panel", "selftest_done"]),
        ),
    )
    .expect("tauri build-config");
}

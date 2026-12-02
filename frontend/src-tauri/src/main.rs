// Geen console-venster op Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Linux: WebKitGTK en Tauri gebruiken XDG-mappen; die naar de data-map wijzen
    // zodat er niets in ~/.local, ~/.config of ~/.cache komt.
    boltstation_lib::redirect_user_dirs();
    boltstation_lib::run();
}

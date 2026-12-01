// Geen console-venster op Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    boltstation_lib::run();
}

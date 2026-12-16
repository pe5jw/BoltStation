fn main() {
    // Eigen commando's als permissies, zodat ze ook werken vanaf de interface
    // die de engine serveert (http://127.0.0.1:<poort>).
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&["engine_info", "engine_restart", "web_config", "web_config_set", "web_certs_open", "web_ca_install", "app_config", "app_config_set", "close_choice", "open_url", "set_ui_lang", "tts_status", "tts_install_piper", "tts_install_voice", "tts_remove_voice", "tts_synth", "tts_settings", "tts_set_settings", "tts_open_dir", "engine_ready", "open_panel", "selftest_done",
                "midi_devices", "midi_config", "midi_set_config", "midi_status", "midi_learn", "midi_cancel_learn",
                "log_list", "log_load", "log_save_meta", "log_put_qso", "log_delete_qso", "log_delete", "log_export", "log_settings", "log_set_settings", "n1mm_send",
                "dvk_list", "dvk_save", "recording_save", "recordings_open_dir", "dvk_letter_save", "dvk_letters_status", "sstv_save", "sstv_open_dir", "dvk_load", "dvk_delete", "dvk_labels", "dvk_set_labels", "dvk_rec_start", "dvk_rec_status", "dvk_rec_stop", "wsjtx_status", "wsjtx_apply", "wsjtx_decodes", "wsjtx_reply", "wsjtx_halt", "wsjtx_run_status", "wsjtx_run_config", "wsjtx_start", "wsjtx_stop", "bridge_devices", "bridge_get", "bridge_set", "bridge_status", "ntp_query", "clock_status", "clock_setup", "clock_resync", "winkey_get", "winkey_set", "winkey_status", "cwkey_config", "cwkey_status",
            ]),
        ),
    )
    .expect("tauri build-config");
}

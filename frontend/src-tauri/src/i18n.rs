// Taal van de meldingen die de desktop-app zelf maakt (foutmeldingen, tray-menu).
// De frontend zet de taal met `set_ui_lang`; die wordt bewaard in <data>/ui-lang,
// zodat ook het tray-menu bij het starten de goede taal heeft.

use std::sync::atomic::{AtomicU8, Ordering};

static LANG: AtomicU8 = AtomicU8::new(u8::MAX);

fn file() -> std::path::PathBuf {
    crate::engine::data_dir().join("ui-lang")
}

fn code(s: &str) -> u8 {
    match s.trim() {
        "en" => 1,
        "de" => 2,
        _ => 0,
    }
}

/// 0 = nl, 1 = en, 2 = de
pub fn lang() -> u8 {
    let l = LANG.load(Ordering::Relaxed);
    if l != u8::MAX {
        return l;
    }
    let l = std::fs::read_to_string(file()).map(|s| code(&s)).unwrap_or(0);
    LANG.store(l, Ordering::Relaxed);
    l
}

#[tauri::command]
pub fn set_ui_lang(lang: String) {
    let l = code(&lang);
    LANG.store(l, Ordering::Relaxed);
    let _ = std::fs::write(file(), ["nl", "en", "de"][l as usize]);
}

/// `tr!("nl {x}", "en {x}", "de {x}")` → String in de gekozen taal.
/// Met losse argumenten: `tr!("nl {}", "en {}", "de {}"; a)`.
#[macro_export]
macro_rules! tr {
    ($nl:literal, $en:literal, $de:literal $(; $($arg:expr),+)?) => {
        match $crate::i18n::lang() {
            1 => format!($en $(, $($arg),+)?),
            2 => format!($de $(, $($arg),+)?),
            _ => format!($nl $(, $($arg),+)?),
        }
    };
}

#[cfg(test)]
mod tests {
    #[test]
    fn kiest_taal() {
        let x = 3;
        super::LANG.store(1, std::sync::atomic::Ordering::Relaxed);
        assert_eq!(tr!("drie {x}", "three {x}", "drei {x}"), "three 3");
        super::LANG.store(2, std::sync::atomic::Ordering::Relaxed);
        assert_eq!(tr!("a {}", "b {}", "c {}"; x + 1), "c 4");
    }
}

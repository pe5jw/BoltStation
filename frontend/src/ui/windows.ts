import { T } from "../i18n";
// Losse vensters per paneel. In Tauri: echte native vensters (vrij over alle
// monitoren, positie/grootte onthouden in <data>/windows.json). In een browser: popup.

export type PanelId = "trx" | "audio" | "dsp" | "cw" | "digital" | "memory" | "hardware" | "log" | "bandmap" | "settings";

/** Vensters die in de menubalk staan; Audio, DSP, Hardware en Geheugen zitten in Instellingen; CW is een tabblad in de Decoder. */
export const MENU: PanelId[] = ["trx", "digital", "bandmap", "log", "settings"];

export const PANELS: { id: PanelId; title: string; w: number; h: number }[] = [
  { id: "trx", title: T("TRX"), w: 1280, h: 800 },
  { id: "audio", title: T("Audio"), w: 980, h: 760 },
  { id: "dsp", title: T("DSP"), w: 520, h: 640 },
  { id: "cw", title: T("CW"), w: 660, h: 520 },
  { id: "digital", title: T("Decoder"), w: 820, h: 760 },
  { id: "memory", title: T("Geheugen"), w: 640, h: 560 },
  { id: "hardware", title: T("Hardware"), w: 820, h: 820 },
  { id: "log", title: T("Log"), w: 1000, h: 820 },
  { id: "bandmap", title: T("Bandmap"), w: 520, h: 820 },
  { id: "settings", title: T("Instellingen"), w: 960, h: 860 },
];

const isTauri = () => "__TAURI_INTERNALS__" in window;

export async function openPanel(id: PanelId) {
  const p = PANELS.find((x) => x.id === id)!;
  // Geserveerd door de engine: absoluut adres, anders zou Tauri de ingebouwde kopie laden.
  // Versie-parameter meenemen, zodat ook nieuwe vensters geen oude index.html uit de cache laden.
  const v = new URLSearchParams(location.search).get("v");
  const query = `index.html?panel=${id}${v ? `&v=${encodeURIComponent(v)}` : ""}`;
  const url = location.protocol === "http:" && !location.hostname.endsWith("tauri.localhost")
    ? new URL(query, location.href).href
    : query;
  if (!isTauri()) {
    window.open(url, `boltstation-${id}`, `width=${p.w},height=${p.h}`);
    return;
  }
  // De desktop-shell maakt het venster: webview-opslag en positie in de data-map.
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke("open_panel", { label: id, url, title: `BoltStation — ${T(p.title)}`, width: p.w, height: p.h });
  } catch (e) {
    // Niet stil falen: laat zien waarom het venster niet openging.
    alertLater(`Venster "${p.title}" kon niet openen: ${e}`);
  }
}

/** Toon een melding zonder een blokkerende browser-dialoog. */
function alertLater(msg: string) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 8000);
}

/** Instellingen openen op een bepaald tabblad (ook als het venster al open is). */
export async function openSettingsTab(tab: string) {
  try {
    localStorage.setItem("boltstation.settingsTab", tab);
  } catch {
    /* niet erg */
  }
  await openPanel("settings");
  if (isTauri()) {
    const { emit } = await import("@tauri-apps/api/event");
    await emit("boltstation-settings-tab", tab).catch(() => {});
  }
}

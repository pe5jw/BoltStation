// Losse vensters per paneel. In Tauri: echte native vensters (vrij over alle
// monitoren, positie/grootte onthouden door window-state). In een browser: popup.

export type PanelId = "trx" | "dsp" | "cw" | "digital" | "memory" | "hardware" | "log" | "settings";

export const PANELS: { id: PanelId; title: string; w: number; h: number }[] = [
  { id: "trx", title: "TRX", w: 1280, h: 800 },
  { id: "dsp", title: "DSP", w: 520, h: 640 },
  { id: "cw", title: "CW", w: 560, h: 480 },
  { id: "digital", title: "Digitaal", w: 900, h: 600 },
  { id: "memory", title: "Geheugen", w: 640, h: 560 },
  { id: "hardware", title: "Hardware", w: 600, h: 640 },
  { id: "log", title: "Log & spots", w: 800, h: 520 },
  { id: "settings", title: "Instellingen", w: 560, h: 600 },
];

const isTauri = () => "__TAURI_INTERNALS__" in window;

export async function openPanel(id: PanelId) {
  const p = PANELS.find((x) => x.id === id)!;
  // Geserveerd door de engine: absoluut adres, anders zou Tauri de ingebouwde kopie laden.
  const url = location.protocol === "http:" && !location.hostname.endsWith("tauri.localhost")
    ? new URL(`index.html?panel=${id}`, location.href).href
    : `index.html?panel=${id}`;
  if (!isTauri()) {
    window.open(url, `boltstation-${id}`, `width=${p.w},height=${p.h}`);
    return;
  }
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const existing = await WebviewWindow.getByLabel(id);
  if (existing) {
    await existing.unminimize();
    await existing.show();
    await existing.setFocus();
    return;
  }
  new WebviewWindow(id, {
    url,
    title: `BoltStation — ${p.title}`,
    width: p.w,
    height: p.h,
    minWidth: 320,
    minHeight: 200,
    resizable: true,
  });
}

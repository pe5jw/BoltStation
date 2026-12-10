// Digimodes: filter (en signaal) in het midden van de panadapter.
//
// Op DIGU/DIGL ligt het filter een paar kHz naast de VFO (RTTY rond 2,2 kHz),
// terwijl de panadapter rond de ontvangstfrequentie van de radio (de LO)
// getekend wordt; bij inzoomen valt het filter dan aan de rand. Daarom zet
// BoltStation in digimodes CTUN aan en de LO op het midden van het filter. De
// engine verschuift het signaal in de DSP terug (CTUN-shift), dus de tonen
// veranderen niet; bij zenden zet de engine de LO zelf even op de VFO.
// Buiten digimodes gaat CTUN weer uit (de engine zet de LO dan terug op de VFO).
//
// Draait alleen in het TRX-venster (één eigenaar van de LO).

import type { EngineClient, EngineState } from "./client";
import { Signal } from "./client";

const KEY = "boltstation.digCenter";

/** Instelling: digimodes in het midden (standaard aan). */
export const digCenterOn = new Signal<boolean>((() => {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
})());

export function setDigCenter(on: boolean) {
  digCenterOn.set(on);
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* niet erg */
  }
}

type CtunState = EngineState & { ctunEnabled?: boolean; radioLoHz?: number };

/** Gewenste LO, of null als er niet gecentreerd hoeft te worden. */
export function wantedLo(s: Pick<EngineState, "mode" | "vfoHz" | "filterLowHz" | "filterHighHz">, on: boolean): number | null {
  if (!on || (s.mode !== "DIGU" && s.mode !== "DIGL")) return null;
  return Math.round(s.vfoHz + (s.filterLowHz + s.filterHighHz) / 2);
}

let started = false;
export function startDigCenter(engine: EngineClient) {
  if (started) return;
  started = true;
  let busy = false;
  let lastPost = 0;

  const post = async (path: string, body: unknown) => {
    busy = true;
    lastPost = Date.now();
    try {
      await fetch(`${engine.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      /* volgende tick opnieuw */
    } finally {
      busy = false;
    }
  };

  const tick = () => {
    const s = engine.state.get() as CtunState | null;
    if (!s || s.status !== "Connected" || busy) return;
    const m = engine.mox.get();
    if (m.mox || m.tun) return; // tijdens zenden beheert de engine de LO
    if (Date.now() - lastPost < 120) return;
    const lo = wantedLo(s, digCenterOn.get());
    if (lo != null) {
      if (!s.ctunEnabled) return void post("/api/radio/ctun", { enabled: true });
      if (Math.abs((s.radioLoHz ?? s.vfoHz) - lo) > 2) void post("/api/radio/lo", { hz: lo });
    } else if (s.ctunEnabled) {
      // BoltStation gebruikt CTUN alleen hiervoor: uitzetten = LO terug op de VFO
      void post("/api/radio/ctun", { enabled: false });
    }
  };

  engine.state.subscribe(tick);
  engine.mox.subscribe(tick);
  digCenterOn.subscribe(tick);
  window.setInterval(tick, 500);
  tick();
}

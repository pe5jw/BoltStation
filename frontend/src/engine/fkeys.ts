// F-toetsen vanaf MIDI: één actie per F-toets voor alle modes.
// Is het Log-venster open, dan voert dat hem uit (met call, uitwisseling, run/S&P).
// Anders doet het TRX-venster het zelf: CW-macro's uit het CW-venster,
// spraakgeheugen bij SSB/AM/FM, RTTY-/PSK-macro's uit het Decoder-venster.

import { abortCw, getDxCall, sendMacro } from "./cw";
import { digSub, pskTone } from "./digmode";
import { loadPsk, loadPskMacros, pskMode, sendPsk } from "./psk";
import { expandStation, loadStation, station } from "./station";
import type { EngineClient } from "./client";
import { dvkPlay } from "./dvk";
import { loadRttyMacros, sendRtty } from "./rtty";
import { stopTxAudio } from "./txaudio";

export const FKEY_EVENT = "boltstation.fkey";
export const FKEY_ACK = "boltstation.fkeyAck";

export async function fireFkey(engine: EngineClient, n: number) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    localStorage.setItem(FKEY_EVENT, JSON.stringify({ n, id }));
  } catch {
    /* geen opslag: zelf uitvoeren */
  }
  await new Promise((r) => setTimeout(r, 250));
  if (localStorage.getItem(FKEY_ACK) === id) return; // Log-venster deed het
  const mode = engine.state.get()?.mode;
  if (mode === "CWU" || mode === "CWL") {
    if (n <= 6) await sendMacro(engine, n - 1);
  } else if (mode === "USB" || mode === "LSB" || mode === "AM" || mode === "SAM" || mode === "FM" || mode === "FreeDv") {
    await dvkPlay(engine, n);
  } else if (mode === "DIGL" || mode === "DIGU") {
    const sub = digSub.get();
    if (sub !== "rtty" && sub !== "psk") return; // WSPR/FT: geen macro's
    const m = (sub === "psk" ? loadPskMacros() : loadRttyMacros())[n - 1];
    if (!m?.trim()) return;
    const st = station.get().callsign ? station.get() : await loadStation(engine);
    const text = expandStation(m, st, getDxCall());
    if (sub === "psk") await sendPsk(engine, `\n${text} \n`, pskTone.get(), pskMode(loadPsk().mode), mode === "DIGL");
    else await sendRtty(engine, `\n${text.toUpperCase()} \n`);
  }
}

export function stopAllTx(engine: EngineClient) {
  stopTxAudio();
  void abortCw(engine).catch(() => {});
}


/**
 * F1…F8 en Esc in elk BoltStation-venster (behalve Log en Decoder, die ze zelf afhandelen):
 * de toets doet wat bij de gekozen mode hoort, ook als het Decoder-venster dicht is.
 */
export function installGlobalFkeys(engine: EngineClient) {
  const h = (e: KeyboardEvent) => {
    const f = /^F([1-8])$/.exec(e.key);
    if (f && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      void fireFkey(engine, Number(f[1])).catch(() => {});
    } else if (e.key === "Escape") {
      stopAllTx(engine);
    }
  };
  window.addEventListener("keydown", h);
  return () => window.removeEventListener("keydown", h);
}

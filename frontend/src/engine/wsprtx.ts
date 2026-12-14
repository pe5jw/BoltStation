// WSPR zenden als losse dienst, los van het WSPR-tabblad.
//
// Voorheen zat de zendplanning in het tabblad zelf: wie naar een ander tabblad
// (CW, RTTY, …) ging, zette het zenden daarmee ongemerkt uit. Nu loopt het door
// zolang het Decoder-venster open is; het tabblad toont alleen de stand.

import { type EngineClient, Signal } from "./client";
import { nowMs } from "./clock";
import { playToAir, stopTxAudio, txFailure, txPlaying } from "./txaudio";
import { loadWsprTx, msToNextSlot, wsprAudio, wsprSymbols, wsprValidate } from "./wspr";

import { T } from "../i18n";
export interface WsprTxState {
  on: boolean;
  next: { at: number; tx: boolean } | null;
  note: string;
  count: number;
}

export const wsprTx = new Signal<WsprTxState>({ on: false, next: null, note: "", count: 0 });

/** roepnaam en 4-tekens-locator (uit Instellingen → Station), door het tabblad bijgewerkt */
let station = { call: "", grid: "" };
export function setWsprStation(call: string, grid: string) {
  station = { call, grid: grid.slice(0, 4).toUpperCase() };
}

const utc = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const patch = (p: Partial<WsprTxState>) => wsprTx.set({ ...wsprTx.get(), ...p });

let timer = 0;
let busy = false;
let force = false;

function plan() {
  const pct = loadWsprTx().percent;
  const tx = force || Math.random() * 100 < pct;
  force = false;
  patch({ next: { at: nowMs() + msToNextSlot(nowMs()), tx } });
}

/** De eerstvolgende periode zeker zenden (om te testen). */
export function wsprTxForceNext() {
  const n = wsprTx.get().next;
  if (n) patch({ next: { ...n, tx: true } });
  else force = true;
}

export function wsprTxStop() {
  window.clearInterval(timer);
  timer = 0;
  if (txPlaying.get()?.label.startsWith("WSPR")) stopTxAudio();
  patch({ on: false, next: null });
}

export function wsprTxStart(engine: EngineClient) {
  if (timer) return;
  patch({ on: true, note: "" });
  plan();
  // Elke 200 ms kijken of het moment er is (een lange setTimeout kan door de
  // webview uitgesteld worden); lukt zenden niet, dan staat de reden in beeld.
  const tick = async () => {
    const slot = wsprTx.get().next;
    if (busy || !slot) return;
    const late = nowMs() - slot.at;
    if (late < 0) return;
    const when = utc(slot.at - 1000);
    if (!slot.tx) return plan();
    if (late > 2000) {
      patch({ note: `${when}: niet gezonden, ${Math.round(late / 1000)} s te laat (venster werd afgeremd?)` });
      return plan();
    }
    const s = engine.state.get();
    const t = { ...loadWsprTx(), ...station };
    const why =
      s?.status !== "Connected"
        ? T("radio niet verbonden")
        : s.mode !== "USB" && s.mode !== "DIGU"
          ? `mode is ${s.mode} (moet USB of DIGU zijn)`
          : !t.call || !t.grid
            ? T("geen roepnaam of locator (Instellingen → Station)")
            : wsprValidate(t.call, t.grid, t.dbm);
    if (why) {
      patch({ note: `${when}: niet gezonden, ${why}` });
      return plan();
    }
    busy = true;
    try {
      const audio = wsprAudio(wsprSymbols(t.call, t.grid, t.dbm), t.audioHz);
      patch({ count: wsprTx.get().count + 1, note: "" });
      // Zendfilter tijdelijk op het WSPR-venster (1400–1600 Hz): de engine toetst
      // de hele zendbandbreedte aan het bandplan. Daarna het eigen filter terug
      // (DIGU/DIGL delen één zendfilter, RTTY heeft 2125/2295 Hz nodig).
      const prevLo = s?.txFilterLowHz;
      const prevHi = s?.txFilterHighHz;
      await engine.setTxFilter(1400, 1600);
      let ok = false;
      try {
        ok = await playToAir(engine, audio, { label: `WSPR ${t.call} ${t.grid} ${t.dbm}`, preMs: 0, tailMs: 60 });
      } finally {
        if (prevLo !== undefined && prevHi !== undefined && (prevLo !== 1400 || prevHi !== 1600)) await engine.setTxFilter(prevLo, prevHi);
      }
      if (!ok && timer) patch({ note: `${when}: niet (helemaal) gezonden, ${txFailure.get() ?? T("handmatig gestopt")}` });
      else if (ok) patch({ note: `${when}: gezonden (${t.call} ${t.grid} ${t.dbm} dBm)` });
    } catch (e) {
      patch({ note: `${when}: fout bij zenden: ${String((e as Error).message ?? e)}` });
    } finally {
      busy = false;
      if (timer) plan();
    }
  };
  timer = window.setInterval(() => void tick(), 200);
}

// Tijdcontrole via NTP (Instellingen → Koppelingen). Standaard UIT: aanzetten
// betekent een klein tijdverzoek naar de gekozen server (internet of eigen netwerk).
// De pc-klok wordt niet verzet; BoltStation rekent de gemeten afwijking zelf door
// (WSPR-zenden en de WSPR-decoder van de engine).

import { Signal } from "./client";

import { T } from "../i18n";
export interface NtpSettings {
  enabled: boolean;
  server: string;
}
export interface ClockState {
  /** echte tijd − pc-tijd, ms */
  offsetMs: number;
  rttMs: number;
  server: string;
  atMs: number;
  error?: string;
}

const SET_KEY = "boltstation.ntp";
const STATE_KEY = "boltstation.clock";
const EVERY_MS = 15 * 60_000;
const VALID_MS = 2 * 3600_000;

const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? { ...d, ...JSON.parse(v) } : d;
  } catch {
    return d;
  }
};

export const ntpSettings = new Signal<NtpSettings>(read(SET_KEY, { enabled: false, server: "pool.ntp.org" }));
export const clockState = new Signal<ClockState | null>(read<ClockState | null>(STATE_KEY, null));

window.addEventListener("storage", (e) => {
  if (e.key === SET_KEY) ntpSettings.set(read(SET_KEY, ntpSettings.get()));
  if (e.key === STATE_KEY) clockState.set(read<ClockState | null>(STATE_KEY, null));
});

export function setNtpSettings(p: Partial<NtpSettings>) {
  const n = { ...ntpSettings.get(), ...p };
  ntpSettings.set(n);
  try {
    localStorage.setItem(SET_KEY, JSON.stringify(n));
  } catch {
    /* niet erg */
  }
}

/** Gemeten afwijking (ms) als NTP aan staat en de meting recent en geldig is, anders 0. */
export function clockOffsetMs(): number {
  const s = ntpSettings.get();
  const c = clockState.get();
  if (!s.enabled || !c || c.error || Date.now() - c.atMs > VALID_MS) return 0;
  return c.offsetMs;
}

/** De gecorrigeerde tijd (ms sinds 1970). */
export const nowMs = () => Date.now() + clockOffsetMs();

const inApp = () => "__TAURI_INTERNALS__" in window;

/** Nu meten (vanuit elk venster). */
export async function syncNow(): Promise<ClockState> {
  const s = ntpSettings.get();
  let st: ClockState;
  if (!inApp()) {
    st = { offsetMs: 0, rttMs: 0, server: s.server, atMs: Date.now(), error: T("alleen in de BoltStation-app") };
  } else {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const r = await invoke<{ offsetMs: number; rttMs: number; server: string }>("ntp_query", { server: s.server });
      st = { ...r, atMs: Date.now() };
    } catch (e) {
      // een mislukte meting houdt de vorige geldige waarde vast
      const prev = clockState.get();
      st = prev && !prev.error ? { ...prev, error: String(e) } : { offsetMs: 0, rttMs: 0, server: s.server, atMs: Date.now(), error: String(e) };
    }
  }
  clockState.set(st);
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(st));
  } catch {
    /* niet erg */
  }
  return st;
}

/** In het hoofdvenster: meten bij het starten, bij aanzetten en elke 15 minuten. */
export function startClockSync() {
  let timer = 0;
  const schedule = () => {
    window.clearInterval(timer);
    if (!ntpSettings.get().enabled) return;
    void syncNow();
    timer = window.setInterval(() => void syncNow(), EVERY_MS);
  };
  let last = JSON.stringify(ntpSettings.get());
  ntpSettings.subscribe(() => {
    const now = JSON.stringify(ntpSettings.get());
    if (now !== last) {
      last = now;
      schedule();
    }
  });
  schedule();
}

/** "+0,3 s" */
export function fmtOffset(ms: number) {
  const s = ms / 1000;
  return `${s >= 0 ? "+" : "−"}${Math.abs(s).toFixed(Math.abs(s) < 10 ? 2 : 1).replace(".", ",")} s`;
}

// WSPR zenden: type-1-bericht (call, 4-teken locator, vermogen in dBm).
// Geschreven naar de openbare protocolbeschrijving (G4JNT, "The WSPR Coding
// Process"): 50 bits bron → convolutiecode K=32 r=1/2 → bit-reverse-interleave
// → met de synchronisatievector tot 162 4-FSK-symbolen (1,4648 Hz, 0,683 s).

import type { EngineClient } from "./client";

import { T } from "../i18n";
const SYNC = [
  1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0,
  1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0,
  0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0,
  0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 0,
];

export const WSPR_POWERS = [0, 3, 7, 10, 13, 17, 20, 23, 27, 30, 33, 37, 40, 43, 47, 50, 53, 57, 60];
export const TONE_SPACING = 12000 / 8192; // 1,4648 Hz
export const SYMBOL_SEC = 8192 / 12000; // 0,6827 s

const charVal = (c: string) => {
  if (c >= "0" && c <= "9") return c.charCodeAt(0) - 48;
  if (c >= "A" && c <= "Z") return c.charCodeAt(0) - 55;
  if (c === " ") return 36;
  throw new Error(`ongeldig teken in call: ${c}`);
};

/** Controleert en normaliseert; geeft een foutmelding of null. */
export function wsprValidate(call: string, grid: string, dbm: number): string | null {
  const c = call.trim().toUpperCase();
  if (c.includes("/")) return T("Calls met / (bv. PE5JW/P) vragen een ander WSPR-berichttype; nog niet ondersteund.");
  if (!/^[A-Z0-9]{3,6}$/.test(c)) return T("Call: 3 tot 6 letters/cijfers.");
  try {
    normCall(c);
  } catch (e) {
    return (e as Error).message;
  }
  if (!/^[A-R]{2}[0-9]{2}$/i.test(grid.trim().slice(0, 4))) return T("Locator: 4 tekens, bv. JO22.");
  if (!WSPR_POWERS.includes(dbm)) return T("Vermogen moet een WSPR-waarde zijn (0, 3, 7, 10 … 60 dBm).");
  return null;
}

/** Call op 6 posities; het derde teken moet een cijfer zijn. */
function normCall(c: string): string {
  let s = c;
  if (/^[A-Z0-9][0-9]/.test(s)) s = " " + s; // bv. G4ABC → " G4ABC"
  if (!/^.{2}[0-9]/.test(s)) throw new Error(T("Call: het cijfer moet op de 2e of 3e plaats staan (bv. PE5JW, G4ABC)."));
  s = s.padEnd(6, " ");
  if (!/^.{3}[A-Z ]{3}$/.test(s)) throw new Error(T("Call: na het cijfer alleen letters."));
  return s;
}

/** 162 symbolen (0…3). */
export function wsprSymbols(call: string, grid: string, dbm: number): number[] {
  const c = normCall(call.trim().toUpperCase());
  let n = charVal(c[0]);
  n = n * 36 + charVal(c[1]);
  n = n * 10 + charVal(c[2]);
  for (let i = 3; i < 6; i++) n = n * 27 + (charVal(c[i]) - 10);

  const g = grid.trim().toUpperCase();
  const m1 = (179 - 10 * (g.charCodeAt(0) - 65) - (g.charCodeAt(2) - 48)) * 180 + 10 * (g.charCodeAt(1) - 65) + (g.charCodeAt(3) - 48);
  const m = m1 * 128 + dbm + 64;

  // 50 bits: n (28) + m (22), MSB eerst, gevolgd door 31 nullen (staart)
  const bits: number[] = [];
  for (let i = 27; i >= 0; i--) bits.push(Math.floor(n / 2 ** i) % 2);
  for (let i = 21; i >= 0; i--) bits.push(Math.floor(m / 2 ** i) % 2);
  for (let i = 0; i < 31; i++) bits.push(0);

  // Convolutiecode K=32, r=1/2
  const P1 = 0xf2d05351;
  const P2 = 0xe4613c47;
  const parity = (x: number) => {
    let v = x >>> 0;
    v ^= v >>> 16;
    v ^= v >>> 8;
    v ^= v >>> 4;
    v ^= v >>> 2;
    v ^= v >>> 1;
    return v & 1;
  };
  let reg = 0;
  const coded: number[] = [];
  for (const b of bits) {
    reg = ((reg << 1) | b) >>> 0;
    coded.push(parity(reg & P1), parity(reg & P2));
  }

  // Interleave: bit-omgekeerde index van 0…255, alleen < 162
  const inter = new Array(162).fill(0);
  let p = 0;
  for (let i = 0; i < 256 && p < 162; i++) {
    let j = 0;
    for (let k = 0; k < 8; k++) if (i & (1 << k)) j |= 1 << (7 - k);
    if (j < 162) inter[j] = coded[p++];
  }
  return inter.map((d, i) => SYNC[i] + 2 * d);
}

/** Audio (48 kHz) van een WSPR-uitzending; `audioHz` = midden van de 4 tonen (bv. 1500). */
export function wsprAudio(symbols: number[], audioHz: number, rate = 48000): Float32Array {
  const per = SYMBOL_SEC * rate;
  const n = Math.ceil(symbols.length * per);
  const out = new Float32Array(n);
  let phase = 0;
  const ramp = Math.round(rate * 0.01);
  for (let i = 0; i < n; i++) {
    const sym = symbols[Math.min(symbols.length - 1, Math.floor(i / per))];
    const f = audioHz + (sym - 1.5) * TONE_SPACING;
    phase += (2 * Math.PI * f) / rate;
    if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
    out[i] = 0.8 * Math.min(1, i / ramp, (n - i) / ramp) * Math.sin(phase);
  }
  return out;
}

/** Milliseconden tot het volgende WSPR-moment (even minuut + 1 s). */
export function msToNextSlot(now: number) {
  const period = 120_000;
  const next = Math.ceil((now - 1000) / period) * period + 1000;
  return next - now;
}

// ---------- Ontvangen: de WSPR-decoder van de engine ----------


export interface WsprReceiverStatus {
  receiver: number;
  enabled: boolean;
  dialHz: number;
  mode: string;
  usable: boolean;
  reason?: string | null;
  capturingSlotStartUnixMs?: number | null;
}
export interface WsprStatus {
  available: boolean;
  version?: string | null;
  enabled: boolean;
  depth: string;
  receivers: WsprReceiverStatus[];
  lastSeq: number;
  lastError?: string | null;
  leaseExpiresUnixMs?: number | null;
}
export interface WsprSpot {
  snrDb: number;
  dtSec: number;
  frequencyHz: number;
  driftHz: number;
  message: string;
}
export interface WsprSlot {
  seq: number;
  receiver: number;
  slotStartUnixMs: number;
  dialHz: number;
  decodeMs: number;
  outcome: "decoded" | "skipped";
  skipReason?: string | null;
  spots: WsprSpot[];
}

async function call<T>(e: EngineClient, method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(e.baseUrl + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) throw new Error(data?.error ?? `${path}: HTTP ${r.status}`);
  return data as T;
}

export const wsprStatus = (e: EngineClient) => call<WsprStatus>(e, "GET", "/api/wspr/decoder");
/** Aanzetten/verlengen (de engine laat het na 90 s zonder verlenging vallen). */
export const wsprEnable = (e: EngineClient, enabled: boolean, deep: boolean, clockOffsetMs = 0) =>
  call<WsprStatus>(e, "PUT", "/api/wspr/decoder", { enabled, receivers: [0], depth: deep ? "deep" : "normal", clockOffsetMs });
/** Afgeronde periodes na `after`. De engine antwoordt met `{ lastSeq, slots }`. */
export async function wsprSlots(e: EngineClient, after: number): Promise<{ lastSeq: number; slots: WsprSlot[] }> {
  const r = await call<{ lastSeq?: number; slots?: WsprSlot[] } | WsprSlot[]>(e, "GET", `/api/wspr/decoder/slots?after=${after}`);
  if (Array.isArray(r)) return { lastSeq: Math.max(after, ...r.map((s) => s.seq)), slots: r };
  return { lastSeq: r?.lastSeq ?? after, slots: Array.isArray(r?.slots) ? r.slots : [] };
}

/** WSPR-dialfrequenties (USB), Hz. */
export const WSPR_DIALS: { band: string; hz: number }[] = [
  { band: "160", hz: 1_836_600 },
  { band: "80", hz: 3_568_600 },
  { band: "60", hz: 5_287_200 },
  { band: "40", hz: 7_038_600 },
  { band: "30", hz: 10_138_700 },
  { band: "20", hz: 14_095_600 },
  { band: "17", hz: 18_104_600 },
  { band: "15", hz: 21_094_600 },
  { band: "12", hz: 24_924_600 },
  { band: "10", hz: 28_124_600 },
  { band: "6", hz: 50_293_000 },
];

/** "PE5JW JO22 37" → delen; hash-calls (<…>) en type-2/3-berichten zo goed mogelijk. */
export function parseWsprMessage(msg: string): { call: string; grid: string; dbm: number | null } {
  const p = msg.trim().split(/\s+/);
  const dbm = Number(p[p.length - 1]);
  const call = (p[0] ?? "").replace(/[<>]/g, "");
  const grid = p.length >= 3 && /^[A-R]{2}\d{2}([A-X]{2})?$/i.test(p[1]) ? p[1] : "";
  return { call, grid, dbm: Number.isFinite(dbm) ? dbm : null };
}

/** Midden van een Maidenhead-vak (4 of 6 tekens) → [lat, lon] in graden. */
export function gridToLatLon(g: string): [number, number] | null {
  const s = g.trim().toUpperCase();
  if (!/^[A-R]{2}\d{2}([A-X]{2})?$/.test(s)) return null;
  let lon = (s.charCodeAt(0) - 65) * 20 - 180 + (s.charCodeAt(2) - 48) * 2;
  let lat = (s.charCodeAt(1) - 65) * 10 - 90 + (s.charCodeAt(3) - 48);
  if (s.length === 6) {
    lon += ((s.charCodeAt(4) - 65) * 5) / 60 + 2.5 / 60;
    lat += ((s.charCodeAt(5) - 65) * 2.5) / 60 + 1.25 / 60;
  } else {
    lon += 1;
    lat += 0.5;
  }
  return [lat, lon];
}

/** Afstand (km) en koers (graden) van `from` naar `to`. */
export function distBearing(from: string, to: string): { km: number; deg: number } | null {
  const a = gridToLatLon(from);
  const b = gridToLatLon(to);
  if (!a || !b) return null;
  const r = Math.PI / 180;
  const [la1, lo1, la2, lo2] = [a[0] * r, a[1] * r, b[0] * r, b[1] * r];
  const d = Math.acos(Math.min(1, Math.sin(la1) * Math.sin(la2) + Math.cos(la1) * Math.cos(la2) * Math.cos(lo2 - lo1)));
  const y = Math.sin(lo2 - lo1) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1);
  return { km: Math.round(d * 6371), deg: Math.round(((Math.atan2(y, x) / r) + 360) % 360) };
}

// ---------- Zenden ----------

export interface WsprTxSettings {
  call: string;
  grid: string;
  dbm: number;
  audioHz: number;
  percent: number;
}
const TX_KEY = "boltstation.wsprTx";
export function loadWsprTx(): WsprTxSettings {
  try {
    return { call: "", grid: "", dbm: 37, audioHz: 1500, percent: 20, ...JSON.parse(localStorage.getItem(TX_KEY) ?? "{}") };
  } catch {
    return { call: "", grid: "", dbm: 37, audioHz: 1500, percent: 20 };
  }
}
export function saveWsprTx(s: WsprTxSettings) {
  try {
    localStorage.setItem(TX_KEY, JSON.stringify(s));
  } catch {
    /* niet erg */
  }
}

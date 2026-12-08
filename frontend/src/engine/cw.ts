// CW via de engine: keyer-instellingen (/api/cw/settings), tekst zenden (/api/cw/send),
// stoppen (/api/cw/abort) en de eigen roepnaam (/api/operator, alleen lokaal opgeslagen).

import type { EngineClient } from "./client";

export type KeyerMode = "Straight" | "IambicA" | "IambicB";

export interface CwSettings {
  wpm: number;
  farnsworthWpm: number | null;
  macros: string[];
  sidetoneGainDb: number;
  sidetoneHz: number;
  keyerMode: KeyerMode;
  breakIn: boolean;
  hangMs: number;
  weight: number;
  paddleReverse: boolean;
  rstToSend: string;
  rfDelayMs: number;
  sidetoneEnabled: boolean;
  [k: string]: unknown;
}

async function req<T>(e: EngineClient, method: string, path: string, body?: unknown): Promise<T> {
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

/** laatst bekende snelheid, voor de MIDI-draaiknop */
export let cachedWpm = 20;
export async function getCwSettings(e: EngineClient) {
  const s = await req<CwSettings>(e, "GET", "/api/cw/settings");
  cachedWpm = s.wpm;
  return s;
}
/** Alleen de meegegeven velden worden gewijzigd; geeft de opgeslagen (eventueel begrensde) waarden terug. */
export async function setCwSettings(e: EngineClient, patch: Partial<CwSettings>) {
  if (patch.wpm != null) cachedWpm = patch.wpm;
  const s = await req<CwSettings>(e, "PUT", "/api/cw/settings", patch);
  cachedWpm = s.wpm;
  return s;
}

export const getOperator = (e: EngineClient) => req<{ callsign: string; grid: string }>(e, "GET", "/api/operator");
export const setOperator = (e: EngineClient, callsign: string, grid: string) =>
  req<{ callsign: string; grid: string }>(e, "POST", "/api/operator", { callsign: callsign.trim().toUpperCase(), grid: grid.trim() });

// Prosigns zoals de engine ze kent (MorseEncoder): één teken per prosign.
const PROSIGNS: Record<string, string> = { AR: "+", BT: "=", KN: "(", SK: "*", AS: "%", BK: "\\", SN: "!" };

/** Tekst naar wat de engine kan seinen. Prosigns schrijf je als <AR>, <SK>, <KN>, <BT>, <BK>, <AS>. */
export function cleanCw(text: string) {
  return text
    .toUpperCase()
    .replace(/<([A-Z]{2})>/g, (_m, p: string) => PROSIGNS[p] ?? "")
    .replace(/[^A-Z0-9 !%(*+,\-./:;=?@\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** {MYCALL}, {CALL}, {RST}, {NAME}, {QTH}, {LOC} invullen. */
export function expandMacro(text: string, vars: { mycall: string; call: string; rst: string; name?: string; qth?: string; loc?: string }) {
  return text
    .replace(/\{MYCALL\}/gi, vars.mycall.toUpperCase())
    .replace(/\{NAME\}/gi, (vars.name ?? "").toUpperCase())
    .replace(/\{QTH\}/gi, (vars.qth ?? "").toUpperCase())
    .replace(/\{LOC\}/gi, (vars.loc ?? "").toUpperCase())
    .replace(/\{CALL\}/gi, vars.call.toUpperCase())
    .replace(/\{RST\}/gi, vars.rst.toUpperCase());
}

export async function sendCw(e: EngineClient, text: string, wpm?: number) {
  const t = cleanCw(text);
  if (!t) return;
  await req(e, "POST", "/api/cw/send", { text: t, wpm });
}

export const abortCw = (e: EngineClient) => req(e, "POST", "/api/cw/abort");

// Tegenstation-roepnaam: gedeeld tussen CW-venster en MIDI-macro's in dit venster
const CALL_KEY = "boltstation.cwCall";
export const getDxCall = () => localStorage.getItem(CALL_KEY) ?? "";
export const setDxCall = (c: string) => {
  try {
    localStorage.setItem(CALL_KEY, c);
  } catch {
    /* niet erg */
  }
};

/** Macro n (0…5) zenden zoals de knop in het CW-venster; voor MIDI. */
export async function sendMacro(e: EngineClient, n: number) {
  const { loadStation, station } = await import("./station");
  const [s, op] = await Promise.all([getCwSettings(e), station.get().callsign ? station.get() : loadStation(e)]);
  const m = s.macros[n] ?? "";
  if (!m.trim()) return;
  await sendCw(e, expandMacro(m, { mycall: op.callsign, call: getDxCall(), rst: s.rstToSend || "599", name: op.name, qth: op.qth, loc: op.grid }));
}

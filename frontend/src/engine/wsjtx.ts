// WSJT-X op de achtergrond: starten/stoppen (src-tauri/src/wsjtx_run.rs) en de
// UDP-koppeling voor decodes, antwoorden en Tx stoppen (src-tauri/src/wsjtx.rs).

import type { EngineClient } from "./client";
import { getLogSettings, hasLogStorage, setLogSettings } from "./logbook";
import { loadStation, station } from "./station";

import { T } from "../i18n";
export interface WsjtxDecode {
  id: string;
  new: boolean;
  timeMs: number;
  snr: number;
  dt: number;
  df: number;
  mode: string;
  message: string;
  lowConfidence: boolean;
  offAir: boolean;
}

export interface WsjtxStatus {
  listening: boolean;
  address: string;
  error: string | null;
  lastMessageMs: number;
  clientId: string;
  mode: string;
  dialHz: number;
  qsos: number;
  dxCall: string;
  txEnabled: boolean;
  transmitting: boolean;
  decoding: boolean;
  txDf: number;
  rxDf: number;
  deCall: string;
  txMessage: string;
}

export interface WsjtxInstall {
  path: string;
  kind: string;
  label: string;
}

export interface WsjtxRunStatus {
  running: boolean;
  pid: number | null;
  path: string;
  iniPath: string;
  iniExists: boolean;
  config: { path: string; autoStart: boolean };
  installs: WsjtxInstall[];
  lastExit: string | null;
}

export const isTauri = () => "__TAURI_INTERNALS__" in window;
const inv = async <T,>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export const wsjtxStatus = () => inv<WsjtxStatus>("wsjtx_status");
export const wsjtxDecodes = () => inv<WsjtxDecode[]>("wsjtx_decodes");
export const wsjtxReply = (decode: WsjtxDecode, shift = false) => inv<void>("wsjtx_reply", { decode, shift });
export const wsjtxHalt = (autoOnly = false) => inv<void>("wsjtx_halt", { autoOnly });
export const wsjtxRunStatus = (rescan = false) => inv<WsjtxRunStatus>("wsjtx_run_status", { rescan });
export const wsjtxRunConfig = (config: WsjtxRunStatus["config"]) => inv<void>("wsjtx_run_config", { config });
export const wsjtxStop = () => inv<void>("wsjtx_stop");

interface TciStatus {
  currentlyEnabled: boolean;
  currentPort: number;
  pendingEnabled: boolean;
  pendingPort: number;
  pendingBindAddress: string;
  requiresRestart: boolean;
}

/** Zorg dat BoltStation naar WSJT-X luistert (UDP); geeft de poort terug. */
async function ensureUdp(): Promise<number> {
  if (!hasLogStorage()) return 2237;
  const s = await getLogSettings();
  const w = s.wsjtx ?? { enabled: false, port: 2237 };
  if (!w.enabled) {
    await setLogSettings({ ...s, wsjtx: { ...w, enabled: true } });
    await inv("wsjtx_apply");
  }
  return w.port || 2237;
}

/** TCI moet aan staan (en actief zijn) voordat WSJT-X kan verbinden. */
export async function tciStatus(engine: EngineClient): Promise<TciStatus | null> {
  try {
    const r = await fetch(`${engine.baseUrl}/api/tci/status`);
    return r.ok ? ((await r.json()) as TciStatus) : null;
  } catch {
    return null;
  }
}

export async function enableTci(engine: EngineClient, tci: TciStatus | null): Promise<void> {
  const r = await fetch(`${engine.baseUrl}/api/tci/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: true, bindAddress: tci?.pendingBindAddress || "127.0.0.1", port: tci?.pendingPort || 40001 }),
  });
  if (!r.ok) throw new Error(T("TCI aanzetten lukte niet; doe het via Instellingen → Koppelingen."));
  await inv("engine_restart");
}

/** WSJT-X starten met de instellingen van BoltStation. */
export async function wsjtxStart(engine: EngineClient): Promise<number> {
  const tci = await tciStatus(engine);
  if (!tci?.currentlyEnabled) throw new Error(T("TCI staat uit. Zet TCI aan (knop hiernaast of Instellingen → Koppelingen)."));
  const st = station.get().callsign ? station.get() : await loadStation(engine);
  if (!st.callsign) throw new Error(T("Vul eerst je roepnaam en locator in (Instellingen → Station)."));
  const udpPort = await ensureUdp();
  return inv<number>("wsjtx_start", { args: { call: st.callsign, grid: st.grid, tciPort: tci.currentPort, udpPort } });
}

/** Tijd van een decode als UTC hhmmss. */
export const fmtTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600) % 24)}${p(Math.floor(s / 60) % 60)}${p(s % 60)}`;
};

/** Modeteken van WSJT-X naar een naam. */
export const modeName = (m: string) => ({ "~": "FT8", "+": "FT4", "`": "FST4", "#": "JT65", "@": "JT9", ":": "Q65", "&": "MSK144" })[m] ?? m;

/** Eenmalig per venster: WSJT-X mee starten als dat is ingesteld. */
let autoTried = false;
export async function wsjtxAutoStart(engine: EngineClient) {
  if (autoTried || !isTauri()) return;
  autoTried = true;
  try {
    const r = await wsjtxRunStatus();
    if (r.config.autoStart && !r.running && r.path) await wsjtxStart(engine);
  } catch (e) {
    console.warn("WSJT-X automatisch starten:", e);
  }
}

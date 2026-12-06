// Frequentiekalibratie, RADE (FreeDV digitale spraak) en het HL2 IO-board.
// Allemaal endpoints van de lokale engine.

import type { EngineClient } from "./client";

async function req<T>(e: EngineClient, method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(e.baseUrl + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!r.ok) throw new Error((data as { error?: string })?.error ?? `${path}: HTTP ${r.status}`);
  return data as T;
}

// ---------- Frequentiekalibratie ----------

export interface FreqCal {
  factor: number;
  ppm: number;
  offsetHzAt10MHz: number;
  externalReference: { enabled: boolean; factor: number; ppm: number; offsetHzAt10MHz: number };
}
export interface CalResult {
  outcome: "Success" | "Busy" | "NotConnected" | "CaptureFailed" | "NoSignal" | "OffsetOutOfRange";
  offsetHz: number | null;
  peakDb: number | null;
  appliedFactor: number | null;
  message: string;
}
export const getFreqCal = (e: EngineClient) => req<FreqCal>(e, "GET", "/api/radio/frequency-calibration");
/** Automatisch: de engine stemt af op de referentiedraaggolf, meet en past toe. */
export const autoCal = (e: EngineClient, referenceHz: number) =>
  req<CalResult>(e, "POST", `/api/radio/frequency-calibration/calibrate?referenceHz=${Math.round(referenceHz)}`);
export const setFreqCalPpm = (e: EngineClient, ppm: number) => req<FreqCal>(e, "POST", "/api/radio/frequency-calibration/set", { ppm });
export const resetFreqCal = (e: EngineClient) => req<FreqCal>(e, "POST", "/api/radio/frequency-calibration/reset");
export const setExtRef = (e: EngineClient, p: { enabled?: boolean; ppm?: number }) =>
  req<FreqCal>(e, "POST", "/api/radio/frequency-calibration/external-reference", p);

// ---------- RADE ----------

export interface RadeStatus {
  available: boolean;
  active: boolean;
  synced: boolean;
  snrDb: number;
  rxText?: string | null;
  libraryVersion?: string | null;
  rid: string;
  txMicLevelDb: number;
  txMicClip: boolean;
  v2Available: boolean;
  protocol?: string | null;
  selection?: string | null;
  bandConventionLsb: boolean;
  transmitting: boolean;
}
export type RadeProtocol = "V1" | "V2" | "Auto";
export interface RadeMic {
  agcEnabled?: boolean;
  agcTargetDb?: number;
  eqEnabled?: boolean;
  eqBassDb?: number;
  eqMidDb?: number;
  eqTrebleDb?: number;
}
export const radeStatus = (e: EngineClient) => req<RadeStatus>(e, "GET", "/api/station/rade/status");
export const radeSelect = (e: EngineClient, active: boolean, protocol: RadeProtocol, txText?: string) =>
  req<RadeStatus>(e, "POST", "/api/station/rade/select", {
    active,
    txText: txText || null,
    protocol,
    preferredProtocol: protocol === "Auto" ? "V1" : protocol,
  });
export const radeMic = (e: EngineClient, cfg: RadeMic) => req<RadeStatus>(e, "POST", "/api/station/rade/mic", cfg);

const RADE_KEY = "boltstation.rade";
export interface RadeSettings {
  protocol: RadeProtocol;
  mic: Required<RadeMic>;
}
export const DEFAULT_RADE: RadeSettings = {
  protocol: "Auto",
  mic: { agcEnabled: false, agcTargetDb: -18, eqEnabled: false, eqBassDb: 0, eqMidDb: 0, eqTrebleDb: 0 },
};
export function loadRade(): RadeSettings {
  try {
    const j = JSON.parse(localStorage.getItem(RADE_KEY) ?? "{}");
    return { ...DEFAULT_RADE, ...j, mic: { ...DEFAULT_RADE.mic, ...(j.mic ?? {}) } };
  } catch {
    return DEFAULT_RADE;
  }
}
export function saveRade(s: RadeSettings) {
  try {
    localStorage.setItem(RADE_KEY, JSON.stringify(s));
  } catch {
    /* niet erg */
  }
}

// ---------- HL2 IO-board ----------

export interface IoBoardStatus {
  supported: boolean;
  present: boolean;
  hardwareVersion: number;
  firmwareMajor: number;
  firmwareMinor: number;
  inputs: number;
  outputs: number;
  reservedOutputs: number;
  fault: number;
  tuner: number;
  frequencyHz?: number | null;
  lastReadUtc?: string | null;
  error?: string | null;
}
export interface IoBoardBand {
  band: string;
  rxAntenna: number;
  txAntenna: number;
}
export interface IoBoardView {
  status: IoBoardStatus;
  bands: IoBoardBand[];
  tuning: "idle" | "waiting" | "tuning" | "finishing" | "failed" | string;
  tunerError?: string | null;
}
export const getIoBoard = (e: EngineClient) => req<IoBoardView>(e, "GET", "/api/radio/hl2-io-board");
export const setIoAntenna = (e: EngineClient, b: IoBoardBand) => req<IoBoardBand[]>(e, "PUT", "/api/radio/hl2-io-board/antenna", b);
export const ioCommand = (e: EngineClient, action: "tune" | "cancel" | "bypass" | "outputs", outputs = 0) =>
  req<IoBoardView>(e, "POST", "/api/radio/hl2-io-board/command", { action, outputs, manualOutputs: action === "outputs" });

// Geheugenkanalen via de engine (/api/station/memories). De engine bewaart ze in zijn
// eigen database in <install>/data; BoltStation houdt zelf niets bij.

import type { EngineClient } from "./client";

export interface Memory {
  id: string;
  name: string;
  group: string | null;
  notes: string | null;
  revision: number;
  frequencyHz: number;
  mode: string | null;
  filterLowHz: number | null;
  filterHighHz: number | null;
  tuneStepHz: number | null;
  scanSkip: boolean;
  lastRecalledUtcMs: number | null;
  updatedUtcMs: number;
  [k: string]: unknown;
}

export interface MemoryList {
  memories: Memory[];
  total: number;
  libraryTotal: number;
  groups: { group: string | null; count: number }[];
}

async function req<T>(e: EngineClient, method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(e.baseUrl + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) {
    const field = data?.details?.fields?.[0]?.message;
    throw new Error(field ?? data?.error ?? `${path}: HTTP ${r.status}`);
  }
  return data as T;
}

// Velden die een client mag schrijven (StationMemoryWrite)
const WRITE_FIELDS = [
  "name", "frequencyHz", "group", "notes", "mode", "filterLowHz", "filterHighHz", "tuneStepHz", "scanSkip",
  "sourceMode", "split", "rit", "xit", "digital", "rxAntenna", "txAntenna", "squelch", "fm", "catChannel", "shortcutSlot", "p25",
];
const toWrite = (m: Memory) => Object.fromEntries(WRITE_FIELDS.filter((k) => m[k] !== undefined).map((k) => [k, m[k]]));

export function listMemories(e: EngineClient, opts: { query?: string; group?: string | null } = {}) {
  const q = new URLSearchParams({ limit: "2000" });
  if (opts.query) q.set("query", opts.query);
  if (opts.group !== undefined) q.set("group", opts.group ?? "");
  return req<MemoryList>(e, "GET", `/api/station/memories?${q}`);
}

/** Huidige ontvanger opslaan als nieuw kanaal. */
export async function saveCurrent(e: EngineClient, name: string, group: string | null) {
  const r = await req<{ memory: Memory }>(e, "POST", "/api/station/memories/capture", {
    receiverIndex: 0,
    save: true,
    name: name.trim() || undefined,
    group: group?.trim() || null,
  });
  return r.memory;
}

/** Een bestaand kanaal overschrijven met frequentie/mode/filter van nu (naam en groep blijven). */
export async function overwriteWithCurrent(e: EngineClient, m: Memory) {
  const r = await req<{ memory: Memory }>(e, "POST", "/api/station/memories/capture", {
    receiverIndex: 0,
    save: true,
    id: m.id,
    expectedRevision: m.revision,
  });
  return r.memory;
}

export async function updateMemory(e: EngineClient, m: Memory, patch: Partial<Memory>) {
  const r = await req<{ memory: Memory }>(e, "PUT", `/api/station/memories/${encodeURIComponent(m.id)}`, {
    expectedRevision: m.revision,
    memory: { ...toWrite(m), ...patch },
  });
  return r.memory;
}

export function deleteMemory(e: EngineClient, m: Memory) {
  return req<null>(e, "DELETE", `/api/station/memories/${encodeURIComponent(m.id)}?expectedRevision=${m.revision}`);
}

/** Kanaal oproepen. Velden die de radio niet kent worden overgeslagen. */
export async function recallMemory(e: EngineClient, m: Memory) {
  const r = await req<{ memory: Memory }>(e, "POST", `/api/station/memories/${encodeURIComponent(m.id)}/recall`, {
    expectedRevision: m.revision,
    allowPartial: true,
    receiverIndex: 0,
  });
  return r.memory;
}

/** Naamvoorstel: "7.074 USB" */
export function suggestName(hz: number | undefined, mode: string | undefined) {
  if (!hz) return "";
  const mhz = (hz / 1e6).toFixed(3);
  return mode ? `${mhz} ${mode}` : mhz;
}

export function fmtFreq(hz: number) {
  const t = (hz / 1e6).toFixed(6);
  return t.slice(0, -3) + "." + t.slice(-3);
}

// ── Doorbladeren met MIDI: volgorde = lijst zoals in het Geheugen-tabblad ──
const LAST_KEY = "boltstation.lastMemory";
export async function stepMemory(e: EngineClient, dir: 1 | -1) {
  const { memories } = await listMemories(e);
  if (memories.length === 0) return null;
  const last = localStorage.getItem(LAST_KEY);
  const i = memories.findIndex((m) => m.id === last);
  const next = memories[(i < 0 ? (dir > 0 ? 0 : memories.length - 1) : (i + dir + memories.length) % memories.length)];
  const m = await recallMemory(e, next);
  rememberRecalled(m.id);
  return m;
}
export const rememberRecalled = (id: string) => {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    /* niet erg */
  }
};
export const lastRecalledId = () => localStorage.getItem(LAST_KEY);

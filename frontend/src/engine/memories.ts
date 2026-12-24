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

// ── Beheer: band, meerdere tegelijk, opslaan en laden ──

const MEM_BANDS: [number, number, string][] = [
  [1.8, 2.0, "160m"], [3.5, 4.0, "80m"], [5.25, 5.45, "60m"], [7.0, 7.3, "40m"], [10.1, 10.15, "30m"], [14.0, 14.35, "20m"],
  [18.068, 18.168, "17m"], [21.0, 21.45, "15m"], [24.89, 24.99, "12m"], [28.0, 29.7, "10m"], [50, 54, "6m"], [70, 71, "4m"],
  [144, 148, "2m"], [430, 440, "70cm"],
];
/** Amateurband van een frequentie, of "overig" (omroep, utility, …). */
export function memBand(hz: number) {
  const mhz = hz / 1e6;
  return MEM_BANDS.find(([a, b]) => mhz >= a && mhz <= b)?.[2] ?? "overig";
}
/** Volgorde voor sorteren en keuzelijsten: banden van laag naar hoog, "overig" achteraan. */
export const bandOrder = (b: string) => {
  const i = MEM_BANDS.findIndex((x) => x[2] === b);
  return i < 0 ? 99 : i;
};

export async function createMemory(e: EngineClient, m: Partial<Memory>) {
  const r = await req<{ memory: Memory }>(e, "POST", "/api/station/memories", { memory: toWrite(m as Memory) });
  return r.memory;
}

const refs = (list: Memory[]) => list.map((m) => ({ id: m.id, expectedRevision: m.revision }));

export async function deleteMany(e: EngineClient, list: Memory[]) {
  for (let i = 0; i < list.length; i += 500)
    await req(e, "POST", "/api/station/memories/group-operation", { operation: "delete", memories: refs(list.slice(i, i + 500)) });
}

export async function moveToGroup(e: EngineClient, list: Memory[], group: string | null) {
  for (let i = 0; i < list.length; i += 500)
    await req(e, "POST", "/api/station/memories/group-operation", { operation: "moveToGroup", toGroup: group, memories: refs(list.slice(i, i + 500)) });
}

export interface MemoryFile {
  format: "boltstation-memories";
  version: 1;
  exported: string;
  /** waarmee gefilterd was bij het exporteren (alleen ter info) */
  scope: { band?: string; mode?: string; group?: string };
  memories: Record<string, unknown>[];
}

export function memoriesToFile(list: Memory[], scope: MemoryFile["scope"]): MemoryFile {
  return { format: "boltstation-memories", version: 1, exported: new Date().toISOString(), scope, memories: list.map(toWrite) };
}

const sameChannel = (a: { frequencyHz: number; mode?: string | null; name?: string }, b: Memory) =>
  a.frequencyHz === b.frequencyHz && (a.mode ?? null) === (b.mode ?? null) && (a.name ?? "").trim() === b.name.trim();

/**
 * Een BoltStation-geheugenbestand laden.
 * - "add": erbij zetten; precies dezelfde kanalen (frequentie, mode en naam) worden overgeslagen.
 * - "replace": eerst de bestaande kanalen wissen met een band en mode die ook in het bestand
 *   voorkomen (bv. alle 40m-CW-kanalen), dan het bestand laden.
 */
export async function importMemoryFile(e: EngineClient, text: string, how: "add" | "replace") {
  let f: Partial<MemoryFile>;
  try {
    f = JSON.parse(text);
  } catch {
    throw new Error("Geen geldig geheugenbestand (geen JSON).");
  }
  if (f?.format !== "boltstation-memories" || !Array.isArray(f.memories)) throw new Error("Geen BoltStation-geheugenbestand.");
  const rows = f.memories.filter(
    (m): m is Partial<Memory> & { frequencyHz: number; name: string } =>
      !!m && typeof m.frequencyHz === "number" && m.frequencyHz > 0 && typeof m.name === "string",
  );
  let { memories: existing } = await listMemories(e);
  let removed = 0;
  if (how === "replace") {
    const keys = new Set(rows.map((m) => `${memBand(m.frequencyHz)}|${m.mode ?? ""}`));
    const gone = existing.filter((m) => keys.has(`${memBand(m.frequencyHz)}|${m.mode ?? ""}`));
    await deleteMany(e, gone);
    removed = gone.length;
    existing = existing.filter((m) => !gone.includes(m));
  }
  let added = 0, skipped = 0;
  const failed: string[] = [];
  for (const m of rows) {
    if (existing.some((x) => sameChannel(m, x))) {
      skipped++;
      continue;
    }
    try {
      existing.push(await createMemory(e, m));
      added++;
    } catch (er) {
      failed.push(`${m.name}: ${(er as Error).message}`);
    }
  }
  return { added, skipped, removed, failed };
}

/** Alle kanalen als CSV van de engine (Zeus-formaat). */
export async function exportCsv(e: EngineClient) {
  const r = await fetch(e.baseUrl + "/api/station/memories/export?format=zeus-csv");
  if (!r.ok) throw new Error(`export: HTTP ${r.status}`);
  return r.text();
}

/** CSV laden via de engine (Zeus- of CHIRP-formaat), samenvoegen met wat er al is. */
export async function importCsv(e: EngineClient, text: string) {
  let last: Error | null = null;
  for (const format of ["zeus-csv", "chirp-csv"]) {
    try {
      const options = { mode: "merge" };
      const p = await req<{ previewHash: string; summary: Record<string, number>; rows: { status: string }[] }>(
        e, "POST", "/api/station/memories/import-preview", { format, content: text, options },
      );
      const ok = p.rows.filter((r) => r.status !== "error").length;
      if (ok === 0 && format === "zeus-csv") throw new Error("geen bruikbare regels");
      const c = await req<{ added: number; updated: number; skipped: number }>(e, "POST", "/api/station/memories/import-commit", {
        format, content: text, options, previewHash: p.previewHash,
      });
      return { added: c.added, updated: c.updated, skipped: c.skipped, format };
    } catch (er) {
      last = er as Error;
    }
  }
  throw last ?? new Error("CSV niet herkend.");
}

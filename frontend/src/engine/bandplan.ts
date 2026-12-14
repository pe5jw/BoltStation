// Bandplan / zendbeveiliging van de engine.
//  - standaard: het meegeleverde bandplan (modes per bandsegment);
//  - modes vrij: per amateurband één segment met "Any" (bandgrenzen blijven);
//  - geen controle: de engine-schakelaar "TX guard negeren" (ook buiten de banden).

import type { EngineClient } from "./client";

import { T } from "../i18n";
export interface Region {
  id: string;
  displayName: string;
  shortCode: string;
  parentId: string | null;
}
export interface Segment {
  regionId: string;
  lowHz: number;
  highHz: number;
  label: string;
  allocation: string | number;
  modeRestriction: string | number;
  maxPowerW: number | null;
  notes: string | null;
}
export type PlanLevel = "standaard" | "vrij" | "geen";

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

const isAmateur = (s: Segment) => s.allocation === "Amateur" || s.allocation === 0;
const isAny = (s: Segment) => s.modeRestriction === "Any" || s.modeRestriction === 0;

export const getRegions = (e: EngineClient) => req<Region[]>(e, "GET", "/api/bands/regions");
export const getCurrent = (e: EngineClient) =>
  req<{ regionId: string; region: Region; segments: Segment[]; txGuardIgnore: boolean }>(e, "GET", "/api/bands/current");

export async function getLevel(e: EngineClient): Promise<{ level: PlanLevel; regionId: string }> {
  const c = await getCurrent(e);
  if (c.txGuardIgnore) return { level: "geen", regionId: c.regionId };
  const am = c.segments.filter(isAmateur);
  return { level: am.length > 0 && am.every(isAny) ? "vrij" : "standaard", regionId: c.regionId };
}

/** Aaneengesloten amateursegmenten samenvoegen tot één segment met alle modes. */
export function freeModes(plan: Segment[], regionId: string): Segment[] {
  const sorted = [...plan].sort((a, b) => a.lowHz - b.lowHz);
  const out: Segment[] = [];
  const anyVal = typeof sorted[0]?.modeRestriction === "number" ? 0 : "Any";
  for (const s of sorted) {
    const prev = out[out.length - 1];
    if (isAmateur(s) && prev && isAmateur(prev) && s.lowHz <= prev.highHz + 1) {
      prev.highHz = Math.max(prev.highHz, s.highHz);
      const p = [prev.maxPowerW, s.maxPowerW].filter((x): x is number => x !== null);
      prev.maxPowerW = p.length ? Math.min(...p) : null;
      continue;
    }
    if (isAmateur(s)) {
      const band = s.label.split(/\s+/)[0] || s.label;
      out.push({ ...s, regionId, label: `${band} (alle modes)`, modeRestriction: anyVal, notes: T("BoltStation: modes vrij") });
    } else out.push({ ...s, regionId });
  }
  return out;
}

export async function setLevel(e: EngineClient, level: PlanLevel, regionId: string) {
  if (level === "geen") {
    await req(e, "POST", "/api/bands/guard", { ignore: true });
    return;
  }
  await req(e, "POST", "/api/bands/guard", { ignore: false });
  // eerst terug naar het meegeleverde plan, dan eventueel de modes vrijgeven
  await req(e, "DELETE", `/api/bands/plan/${encodeURIComponent(regionId)}`);
  if (level === "vrij") {
    const p = await req<{ regionId: string; segments: Segment[] }>(e, "GET", `/api/bands/plan?region=${encodeURIComponent(regionId)}`);
    await req(e, "PUT", "/api/bands/plan", { regionId, segments: freeModes(p.segments, regionId) });
  }
}

export const setRegion = (e: EngineClient, regionId: string) => req(e, "POST", "/api/bands/current", { regionId });

/** Eenmalig bij de eerste start van deze versie: modes vrij (op verzoek van de gebruiker). */
export async function bandplanFirstRun(e: EngineClient) {
  const KEY = "boltstation.bandplanInit";
  if (localStorage.getItem(KEY)) return;
  try {
    const { level, regionId } = await getLevel(e);
    if (level === "standaard") await setLevel(e, "vrij", regionId);
    localStorage.setItem(KEY, "1");
  } catch {
    /* engine nog niet klaar: volgende start opnieuw */
  }
}

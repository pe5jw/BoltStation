// Stationsgegevens: één plek voor roepnaam, locator, naam en QTH.
// Roepnaam + locator bewaart de engine (/api/operator, in de data-map);
// naam + QTH staan in de log-instellingen (data/log/settings.json).
// Buiten Tauri (ontwikkelen in de browser) vallen naam/QTH terug op localStorage.

import type { EngineClient } from "./client";
import { Signal } from "./client";
import { getOperator, setOperator } from "./cw";
import { getLogSettings, hasLogStorage, setLogSettings } from "./logbook";

import { T } from "../i18n";
export interface StationInfo {
  callsign: string;
  grid: string;
  name: string;
  qth: string;
}

export const EMPTY_STATION: StationInfo = { callsign: "", grid: "", name: "", qth: "" };
const LS_KEY = "boltstation.station";
const EVENT = "boltstation-station";

/** Laatst bekende stationsgegevens in dit venster. */
export const station = new Signal<StationInfo>({ ...EMPTY_STATION });

async function loadExtra(): Promise<{ name: string; qth: string }> {
  if (hasLogStorage()) {
    const s = (await getLogSettings().catch(() => ({}))) as { station?: { name?: string; qth?: string } };
    return { name: s.station?.name ?? "", qth: s.station?.qth ?? "" };
  }
  try {
    const j = JSON.parse(localStorage.getItem(LS_KEY) ?? "{}");
    return { name: j.name ?? "", qth: j.qth ?? "" };
  } catch {
    return { name: "", qth: "" };
  }
}

async function saveExtra(name: string, qth: string) {
  if (hasLogStorage()) {
    // samenvoegen: de log-instellingen bevatten ook N1MM/WSJT-X/actief log
    const s = (await getLogSettings().catch(() => ({}))) as Record<string, unknown>;
    await setLogSettings({ ...s, station: { name, qth } } as never);
  } else {
    localStorage.setItem(LS_KEY, JSON.stringify({ name, qth }));
  }
}

/** Gegevens ophalen (engine + data-map) en in het signaal zetten. */
export async function loadStation(engine: EngineClient): Promise<StationInfo> {
  const [op, extra] = await Promise.all([getOperator(engine).catch(() => ({ callsign: "", grid: "" })), loadExtra()]);
  const s: StationInfo = { callsign: op.callsign ?? "", grid: op.grid ?? "", ...extra };
  station.set(s);
  return s;
}

/** Locator controleren: 4 of 6 tekens (AA00 of AA00aa). Leeg mag. */
export function gridError(g: string): string | null {
  const t = g.trim();
  if (!t) return null;
  return /^[A-R]{2}[0-9]{2}([A-X]{2})?$/i.test(t) ? null : T("Locator: 4 of 6 tekens, bv. JO32 of JO32kf.");
}

export const normGrid = (g: string) => {
  const t = g.trim();
  return t.length === 6 ? t.slice(0, 4).toUpperCase() + t.slice(4).toLowerCase() : t.toUpperCase();
};

/** Opslaan en de andere BoltStation-vensters laten weten dat het veranderd is. */
export async function saveStation(engine: EngineClient, s: StationInfo): Promise<StationInfo> {
  const err = gridError(s.grid);
  if (err) throw new Error(err);
  const op = await setOperator(engine, s.callsign, normGrid(s.grid));
  await saveExtra(s.name.trim(), s.qth.trim());
  const n: StationInfo = { callsign: op.callsign, grid: op.grid, name: s.name.trim(), qth: s.qth.trim() };
  station.set(n);
  if ("__TAURI_INTERNALS__" in window) {
    const { emit } = await import("@tauri-apps/api/event");
    await emit(EVENT, n).catch(() => {});
  }
  return n;
}

/**
 * In elk venster één keer: gegevens laden, en bijwerken als ze in een ander
 * venster (Instellingen → Station) zijn gewijzigd.
 */
let started = false;
export function startStationSync(engine: EngineClient) {
  if (started) return;
  started = true;
  void loadStation(engine);
  if ("__TAURI_INTERNALS__" in window) {
    void import("@tauri-apps/api/event").then(({ listen }) => listen<StationInfo>(EVENT, (e) => station.set(e.payload)));
  }
  // ook na het (her)verbinden met de engine opnieuw lezen
  let wasConnected = false;
  engine.state.subscribe(() => {
    const c = engine.state.get()?.status === "Connected";
    if (c && !wasConnected) void loadStation(engine);
    wasConnected = c;
  });
}

/** {MYCALL} {NAME} {QTH} {LOC} {CALL} invullen. */
export function expandStation(text: string, s: StationInfo, dxCall = "") {
  return text
    .replace(/\{MYCALL\}/gi, s.callsign)
    .replace(/\{NAME\}/gi, s.name)
    .replace(/\{QTH\}/gi, s.qth)
    .replace(/\{LOC\}/gi, s.grid)
    .replace(/\{CALL\}/gi, dxCall);
}

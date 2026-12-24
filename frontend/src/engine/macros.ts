// Macro's per mode op één plek: Instellingen → Macro's (bewerken, standaard terug, import/export).
// CW-macro's staan in de engine (/api/cw/settings), de rest in localStorage. Vensters die macro's
// gebruiken luisteren naar het storage-event, zodat een wijziging meteen overal geldt.
// Het spraakgeheugen (DVK) heeft zijn eigen beheer en zit hier niet bij.
import { useEffect, useState } from "react";
import type { EngineClient } from "./client";
import { getCwSettings, setCwSettings } from "./cw";
import { DEFAULT_MACROS as DEFAULT_LOG_MACROS, type Macros as LogMacros } from "./logbook";
import { loadPskMacros, PSK_MACRO_KEY } from "./psk";
import { loadRttyMacros, RTTY_MACRO_KEY } from "./rtty";

export const HELL_MACRO_KEY = "boltstation.hellMacros";
export const LOG_MACRO_KEY = "boltstation.logMacros";
/** Wordt gezet als de CW-macro's in de engine veranderen; het CW-venster laadt ze dan opnieuw. */
export const CW_MACRO_REV_KEY = "boltstation.cwMacrosRev";

export const DEFAULT_HELL_MACROS = [
  "CQ CQ CQ de {MYCALL} {MYCALL} pse k",
  "{CALL} de {MYCALL} ",
  "{CALL} de {MYCALL} tnx ur rst 599 name {NAME} qth {QTH} ",
  "{CALL} de {MYCALL} tnx qso 73 sk",
  "", "", "", "",
];

export function loadHellMacros(): string[] {
  try {
    const m = JSON.parse(localStorage.getItem(HELL_MACRO_KEY) ?? "null");
    return Array.isArray(m) && m.length === 8 ? m : DEFAULT_HELL_MACROS;
  } catch {
    return DEFAULT_HELL_MACROS;
  }
}

/** Contest-/logmacro's (Log-venster, F1…F8), Run en S&P. Eén set voor alle logs. */
export function loadLogMacros(): LogMacros {
  try {
    const m = JSON.parse(localStorage.getItem(LOG_MACRO_KEY) ?? "null");
    if (m && isList(m.run, 8) && isList(m.sp, 8)) return m;
  } catch {
    /* standaard */
  }
  return DEFAULT_LOG_MACROS;
}
export const hasLogMacros = () => localStorage.getItem(LOG_MACRO_KEY) != null;

const isList = (v: unknown, n: number): v is string[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "string");

/** Lijst opslaan in localStorage; andere vensters krijgen een storage-event. */
export function saveList(key: string, list: string[] | LogMacros) {
  localStorage.setItem(key, JSON.stringify(list));
  // storage-events komen alleen in andere vensters aan; dit venster zelf ook laten weten
  window.dispatchEvent(new CustomEvent(MACROS_CHANGED, { detail: key }));
}
const MACROS_CHANGED = "boltstation-macros-changed";

/** Macro's uit localStorage, bijgewerkt zodra een ander venster ze wijzigt. */
export function useStoredMacros<V>(key: string, load: () => V): V {
  const [v, setV] = useState(load);
  useEffect(() => {
    const h = (e: StorageEvent) => {
      if (e.key === key) setV(load());
    };
    const own = (e: Event) => {
      if ((e as CustomEvent).detail === key) setV(load());
    };
    window.addEventListener("storage", h);
    window.addEventListener(MACROS_CHANGED, own);
    return () => {
      window.removeEventListener("storage", h);
      window.removeEventListener(MACROS_CHANGED, own);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

// ── import / export ─────────────────────────────────────────────────────

export interface MacroFile {
  format: "boltstation-macros";
  version: 1;
  exported: string;
  cw?: string[];
  rtty?: string[];
  psk?: string[];
  hell?: string[];
  log?: LogMacros;
}

/** Macro's exporteren: één mode (cw, rtty, psk, hell, log) of alles. */
export async function exportMacros(engine: EngineClient, only?: "cw" | "rtty" | "psk" | "hell" | "log"): Promise<MacroFile> {
  const want = (m: string) => !only || only === m;
  const cw = want("cw") ? await getCwSettings(engine).then((s) => s.macros).catch(() => undefined) : undefined;
  return {
    format: "boltstation-macros",
    version: 1,
    exported: new Date().toISOString(),
    cw,
    rtty: want("rtty") ? loadRttyMacros() : undefined,
    psk: want("psk") ? loadPskMacros() : undefined,
    hell: want("hell") ? loadHellMacros() : undefined,
    log: want("log") ? loadLogMacros() : undefined,
  } as MacroFile;
}

/** Bestand inlezen; geeft terug welke modes zijn overgenomen. Onbekende of kapotte onderdelen worden overgeslagen. */
export async function importMacros(engine: EngineClient, text: string): Promise<string[]> {
  let f: Partial<MacroFile>;
  try {
    f = JSON.parse(text);
  } catch {
    throw new Error("Geen geldig macrobestand (geen JSON).");
  }
  if (f?.format !== "boltstation-macros") throw new Error("Geen BoltStation-macrobestand.");
  const done: string[] = [];
  if (isList(f.rtty, 8)) (saveList(RTTY_MACRO_KEY, f.rtty), done.push("RTTY"));
  if (isList(f.psk, 8)) (saveList(PSK_MACRO_KEY, f.psk), done.push("PSK"));
  if (isList(f.hell, 8)) (saveList(HELL_MACRO_KEY, f.hell), done.push("Hell"));
  if (f.log && isList(f.log.run, 8) && isList(f.log.sp, 8)) (saveList(LOG_MACRO_KEY, { run: f.log.run, sp: f.log.sp }), done.push("Log"));
  if (Array.isArray(f.cw) && f.cw.length > 0 && f.cw.every((x) => typeof x === "string")) {
    const cur = await getCwSettings(engine);
    const n = cur.macros.length || 6;
    const list = Array.from({ length: n }, (_, i) => f.cw![i] ?? "");
    await setCwSettings(engine, { macros: list });
    localStorage.setItem(CW_MACRO_REV_KEY, String(Date.now()));
    done.push("CW");
  }
  return done;
}

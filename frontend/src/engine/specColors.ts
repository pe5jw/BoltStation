// Kleuren van het spectrum en de waterval (Instellingen → Weergave).
// Opgeslagen in localStorage en via het storage-event meteen in alle vensters.
import { useSyncExternalStore } from "react";
import { T } from "../i18n";

export type WfPaletteId = "classic" | "blue" | "green" | "fire" | "gray" | "rainbow" | "night";
export type SpecFill = "none" | "light" | "palette";

type Rgb = [number, number, number];

export const WF_PALETTES: { id: WfPaletteId; label: string; stops: Rgb[] }[] = [
  { id: "classic", label: T("Klassiek"), stops: [[0, 0, 0], [0, 0, 140], [0, 170, 220], [240, 230, 0], [230, 30, 0], [255, 255, 255]] },
  { id: "blue", label: T("Blauw"), stops: [[0, 0, 10], [0, 20, 90], [0, 90, 200], [60, 190, 255], [255, 255, 255]] },
  { id: "green", label: T("Groen"), stops: [[0, 0, 0], [0, 50, 10], [0, 160, 40], [180, 255, 60], [255, 255, 200]] },
  { id: "fire", label: T("Vuur"), stops: [[0, 0, 0], [90, 0, 0], [220, 40, 0], [255, 170, 0], [255, 255, 180]] },
  { id: "gray", label: T("Grijs"), stops: [[0, 0, 0], [255, 255, 255]] },
  { id: "rainbow", label: T("Regenboog"), stops: [[0, 0, 0], [40, 0, 120], [0, 80, 255], [0, 220, 120], [255, 240, 0], [255, 60, 0], [255, 0, 160]] },
  { id: "night", label: T("Nacht (rood)"), stops: [[0, 0, 0], [60, 0, 0], [170, 20, 10], [255, 90, 60]] },
];

/** Lijnkleuren voor het spectrum; "custom" = eigen kleur. */
export const SPEC_LINES = ["#7fd4ff", "#ffc400", "#50ff90", "#ffffff", "#ff6060", "#c080ff"];

export interface SpecColors {
  palette: WfPaletteId;
  line: string;
  fill: SpecFill;
  /** dezelfde waterval-kleuren ook in de Decoder (CW, RTTY, PSK, Analyse) */
  decoder: boolean;
}

const KEY = "boltstation.specColors";
const DEFAULTS: SpecColors = { palette: "classic", line: "#7fd4ff", fill: "light", decoder: false };

function load(): SpecColors {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<SpecColors>;
    return {
      palette: WF_PALETTES.some((p) => p.id === v.palette) ? (v.palette as WfPaletteId) : DEFAULTS.palette,
      line: typeof v.line === "string" && /^#[0-9a-f]{6}$/i.test(v.line) ? v.line : DEFAULTS.line,
      fill: v.fill === "none" || v.fill === "light" || v.fill === "palette" ? v.fill : DEFAULTS.fill,
      decoder: v.decoder === true,
    };
  } catch {
    return DEFAULTS;
  }
}

let current = load();
let lut = buildLut(current.palette);
const listeners = new Set<() => void>();
const changed = () => {
  lut = buildLut(current.palette);
  listeners.forEach((l) => l());
};
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      current = load();
      changed();
    }
  });
}

function interp(stops: Rgb[], t: number): Rgb {
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function buildLut(id: WfPaletteId): Uint8ClampedArray {
  const stops = (WF_PALETTES.find((p) => p.id === id) ?? WF_PALETTES[0]).stops;
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const c = interp(stops, i / 255);
    out[i * 3] = c[0];
    out[i * 3 + 1] = c[1];
    out[i * 3 + 2] = c[2];
  }
  return out;
}

export const specColors = () => current;
/** Tabel van 256 kleuren (r,g,b achter elkaar) voor de gekozen waterval-kleuren. */
export const wfLut = () => lut;

/** Waterval-pixel zetten: t = 0…1. */
export function wfPixel(data: Uint8ClampedArray, px: number, t: number, l: Uint8ClampedArray = lut) {
  const i = Math.max(0, Math.min(255, Math.round(t * 255))) * 3;
  data[px * 4] = l[i];
  data[px * 4 + 1] = l[i + 1];
  data[px * 4 + 2] = l[i + 2];
  data[px * 4 + 3] = 255;
}

/** CSS-verloop van een palet (voor de keuzeknoppen). */
export function paletteCss(id: WfPaletteId) {
  const stops = (WF_PALETTES.find((p) => p.id === id) ?? WF_PALETTES[0]).stops;
  return `linear-gradient(90deg, ${stops.map((c, i) => `rgb(${c.join(",")}) ${Math.round((i / (stops.length - 1)) * 100)}%`).join(", ")})`;
}

export function setSpecColors(patch: Partial<SpecColors>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* niet erg */
  }
  changed();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useSpecColors = () => useSyncExternalStore(subscribe, specColors);

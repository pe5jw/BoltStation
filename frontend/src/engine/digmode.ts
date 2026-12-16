// Digimode-keuze onder DIGL/DIGU: RTTY, PSK, Hell, SSTV, WSPR, FT8, FT4.
// De keuze is gedeeld tussen alle vensters (localStorage + event), zodat het
// Decoder-venster het juiste tabblad toont en de panadapter de juiste lijnen.

import { Signal, type EngineClient, type RxMode } from "./client";
import { BANDS } from "./tuning";
import { filterEdges } from "../panels/Trx";
import { loadRtty } from "./rtty";

import { T } from "../i18n";
export type DigSub = "rtty" | "psk" | "hell" | "sstv" | "wspr" | "ft8" | "ft4";
export const DIG_SUBS: { id: DigSub; label: string; uitleg: string }[] = [
  { id: "rtty", label: T("RTTY"), uitleg: T("RTTY 45 Bd in BoltStation (Decoder-venster)") },
  { id: "psk", label: T("PSK"), uitleg: T("PSK31, PSK63, PSK125 en QPSK31 in BoltStation (Decoder-venster)") },
  { id: "hell", label: T("Hell"), uitleg: T("Feld Hell en varianten in BoltStation (Decoder-venster)") },
  { id: "sstv", label: T("SSTV"), uitleg: T("SSTV-beelden ontvangen en zenden (Decoder-venster); BoltStation zet de SSTV-frequentie") },
  { id: "wspr", label: T("WSPR"), uitleg: T("WSPR ontvangen/zenden (Decoder-venster), altijd DIGU") },
  { id: "ft8", label: T("FT8"), uitleg: T("FT8 via WSJT-X; BoltStation zet frequentie, DIGU en filter") },
  { id: "ft4", label: T("FT4"), uitleg: T("FT4 via WSJT-X; BoltStation zet frequentie, DIGU en filter") },
];

const KEY = "boltstation.digSub";
const read = (): DigSub => {
  try {
    const v = localStorage.getItem(KEY) as DigSub | null;
    return v && DIG_SUBS.some((d) => d.id === v) ? v : "rtty";
  } catch {
    return "rtty";
  }
};
export const digSub = new Signal<DigSub>(read());
window.addEventListener("storage", (e) => e.key === KEY && digSub.set(read()));

export function setDigSub(s: DigSub) {
  digSub.set(s);
  try {
    localStorage.setItem(KEY, s);
  } catch {
    /* niet erg */
  }
}

// Dialfrequenties (USB/DIGU), per band. Bron: de gangbare WSJT-X-standaardlijst.
const FT8: Record<string, number> = {
  "160": 1_840_000, "80": 3_573_000, "60": 5_357_000, "40": 7_074_000, "30": 10_136_000, "20": 14_074_000,
  "17": 18_100_000, "15": 21_074_000, "12": 24_915_000, "10": 28_074_000, "6": 50_313_000,
};
const FT4: Record<string, number> = {
  "80": 3_575_000, "40": 7_047_500, "30": 10_140_000, "20": 14_080_000, "17": 18_104_000, "15": 21_140_000,
  "12": 24_919_000, "10": 28_180_000, "6": 50_318_000,
};
const WSPR: Record<string, number> = {
  "160": 1_836_600, "80": 3_568_600, "60": 5_287_200, "40": 7_038_600, "30": 10_138_700, "20": 14_095_600,
  "17": 18_104_600, "15": 21_094_600, "12": 24_924_600, "10": 28_124_600, "6": 50_293_000,
};

/** band (naam) van een frequentie, of de dichtstbijzijnde */
function bandOf(hz: number) {
  const b = BANDS.find((x) => hz >= x.low && hz <= x.high);
  if (b) return b.name;
  return BANDS.reduce((a, x) => (Math.abs(x.hz - hz) < Math.abs(a.hz - hz) ? x : a)).name;
}

// SSTV: gangbare frequenties (80/40 m in LSB, de rest USB)
const SSTV: Record<string, number> = {
  "80": 3_735_000, "40": 7_165_000, "20": 14_230_000, "17": 18_160_000, "15": 21_340_000,
  "12": 24_975_000, "10": 28_680_000, "6": 50_510_000,
};
/** SSTV-zijband per band: onder 10 MHz LSB, daarboven USB. */
export const sstvSide = (hz: number): "DIGL" | "DIGU" => (hz < 10_000_000 ? "DIGL" : "DIGU");

export function dialFor(sub: DigSub, hz: number): number | null {
  const t = sub === "ft8" ? FT8 : sub === "ft4" ? FT4 : sub === "wspr" ? WSPR : sub === "sstv" ? SSTV : null;
  return t ? (t[bandOf(hz)] ?? null) : null;
}

// PSK31: de audiotoon van het gekozen station (Hz), gedeeld tussen vensters
const PSK_KEY = "boltstation.pskTone";
const readPsk = () => {
  const v = Number(localStorage.getItem(PSK_KEY));
  return v >= 200 && v <= 3500 ? v : 1000;
};
export const pskTone = new Signal<number>(readPsk());
window.addEventListener("storage", (e) => e.key === PSK_KEY && pskTone.set(readPsk()));
export function setPskTone(hz: number) {
  const v = Math.round(Math.min(3500, Math.max(200, hz)));
  pskTone.set(v);
  try {
    localStorage.setItem(PSK_KEY, String(v));
  } catch {
    /* niet erg */
  }
}

// Hell: de audiotoon van het signaal (Hz), gedeeld tussen vensters
const HELL_KEY = "boltstation.hellTone";
const readHell = () => {
  const v = Number(localStorage.getItem(HELL_KEY));
  return v >= 200 && v <= 3500 ? v : 1000;
};
export const hellTone = new Signal<number>(readHell());
window.addEventListener("storage", (e) => e.key === HELL_KEY && hellTone.set(readHell()));
export function setHellTone(hz: number) {
  const v = Math.round(Math.min(3500, Math.max(200, hz)));
  hellTone.set(v);
  try {
    localStorage.setItem(HELL_KEY, String(v));
  } catch {
    /* niet erg */
  }
}

/** Filterknoppen per digimode (Hz; ≤ 1000 = smal rond het signaal). */
export const DIG_FILTERS: Record<DigSub, number[]> = {
  rtty: [250, 500, 1000, 3000],
  psk: [100, 250, 500, 3000],
  hell: [250, 500, 1000, 3000],
  sstv: [3000],
  wspr: [200, 3000],
  ft8: [3000, 3600],
  ft4: [3000, 3600],
};

/** Midden van het smalle filter (audio-Hz) per digimode. */
export function digCenter(sub: DigSub): number {
  if (sub === "psk") return pskTone.get();
  if (sub === "hell") return hellTone.get();
  if (sub === "sstv") return 1900;
  if (sub === "wspr") return 1500;
  const s = loadRtty();
  return Math.round(s.lowHz + s.shiftHz / 2);
}

/** Een digimode kiezen vanaf de DIGL- of DIGU-knop. Geeft een melding terug (of null). */
export async function selectDigSub(engine: EngineClient, side: "DIGL" | "DIGU", sub: DigSub): Promise<string | null> {
  const st = engine.state.get();
  if (!st) return null;
  setDigSub(sub);
  // WSPR en FT8/FT4 zijn altijd bovenzijband; SSTV volgt de band
  const dial = dialFor(sub, st.vfoHz);
  const mode: RxMode = sub === "wspr" || sub === "ft8" || sub === "ft4" ? "DIGU" : sub === "sstv" ? sstvSide(dial ?? st.vfoHz) : side;
  let note: string | null = null;
  if (sub === "wspr" || sub === "ft8" || sub === "ft4" || sub === "sstv") {
    if (dial) await engine.setVfo(dial);
    else note = `geen ${sub.toUpperCase()}-frequentie voor deze band`;
  }
  if (st.mode !== mode) await engine.setMode(mode);
  // filter: RTTY smal rond mark/space, de rest 3 kHz
  const bw = sub === "rtty" ? 500 : 3000;
  const [lo, hi] = filterEdges(mode, bw, 600, sub);
  await engine.setFilter(lo, hi);
  return note;
}

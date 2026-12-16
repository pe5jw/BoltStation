// Hellschreiber (Hell): zenden en ontvangen in BoltStation.
//  - Elke letter is een raster van kolommen; elke kolom is 14 beeldpunten,
//    van onder naar boven verzonden. Een punt "aan" = toon (AM) of hoge toon (FSK).
//  - Modes zoals fldigi: Feld Hell, Slow Hell, Hell x5, Hell x9 (AM);
//    FSK Hell 245, FSK Hell 105 en Hell 80 (FSK).
//  - Ontvangen: de toon(en) mengen naar basisband, laagdoorlaat, amplitude per
//    beeldpunt; de interface tekent de kolommen als een "schrijfstrook", twee keer
//    onder elkaar zodat schuin lopende tekst toch heel leesbaar blijft.

import type { EngineClient } from "./client";
import { playToAir } from "./txaudio";

export type HellModeId = "feld" | "slow" | "x5" | "x9" | "fsk245" | "fsk105" | "hell80";
export interface HellMode {
  id: HellModeId;
  name: string;
  /** kolommen per seconde */
  colRate: number;
  fsk: boolean;
  /** FSK: afstand tussen de tonen (Hz) */
  shift: number;
  /** AM: duur van de flanken (ms; 0 = hard) */
  edgeMs: number;
  /** ontvangstbandbreedte (Hz) */
  rxBw: number;
}
export const HELL_MODES: HellMode[] = [
  { id: "feld", name: "Feld Hell", colRate: 17.5, fsk: false, shift: 0, edgeMs: 2, rxBw: 245 },
  { id: "slow", name: "Slow Hell", colRate: 2.1875, fsk: false, shift: 0, edgeMs: 4, rxBw: 30 },
  { id: "x5", name: "Hell x5", colRate: 87.5, fsk: false, shift: 0, edgeMs: 0.2, rxBw: 1225 },
  { id: "x9", name: "Hell x9", colRate: 157.5, fsk: false, shift: 0, edgeMs: 0.1, rxBw: 2205 },
  { id: "fsk245", name: "FSK Hell 245", colRate: 17.5, fsk: true, shift: 122.5, edgeMs: 0, rxBw: 250 },
  { id: "fsk105", name: "FSK Hell 105", colRate: 17.5, fsk: true, shift: 55, edgeMs: 0, rxBw: 120 },
  { id: "hell80", name: "Hell 80", colRate: 35, fsk: true, shift: 300, edgeMs: 0, rxBw: 450 },
];
export const hellMode = (id: HellModeId) => HELL_MODES.find((m) => m.id === id) ?? HELL_MODES[0];
export const ROWS = 14;

// 5×7-lettertype (kolommen van links naar rechts; bit 0 = bovenste rij).
// Elke rij wordt verdubbeld tot 14 punten; per teken 5 kolommen + 2 lege.
const FONT: Record<string, number[]> = {
  " ": [0, 0, 0, 0, 0],
  "!": [0x00, 0x00, 0x5f, 0x00, 0x00],
  '"': [0x00, 0x07, 0x00, 0x07, 0x00],
  "#": [0x14, 0x7f, 0x14, 0x7f, 0x14],
  "$": [0x24, 0x2a, 0x7f, 0x2a, 0x12],
  "%": [0x23, 0x13, 0x08, 0x64, 0x62],
  "&": [0x36, 0x49, 0x55, 0x22, 0x50],
  "'": [0x00, 0x05, 0x03, 0x00, 0x00],
  "(": [0x00, 0x1c, 0x22, 0x41, 0x00],
  ")": [0x00, 0x41, 0x22, 0x1c, 0x00],
  "*": [0x14, 0x08, 0x3e, 0x08, 0x14],
  "+": [0x08, 0x08, 0x3e, 0x08, 0x08],
  ",": [0x00, 0x50, 0x30, 0x00, 0x00],
  "-": [0x08, 0x08, 0x08, 0x08, 0x08],
  ".": [0x00, 0x60, 0x60, 0x00, 0x00],
  "/": [0x20, 0x10, 0x08, 0x04, 0x02],
  "0": [0x3e, 0x51, 0x49, 0x45, 0x3e],
  "1": [0x00, 0x42, 0x7f, 0x40, 0x00],
  "2": [0x42, 0x61, 0x51, 0x49, 0x46],
  "3": [0x21, 0x41, 0x45, 0x4b, 0x31],
  "4": [0x18, 0x14, 0x12, 0x7f, 0x10],
  "5": [0x27, 0x45, 0x45, 0x45, 0x39],
  "6": [0x3c, 0x4a, 0x49, 0x49, 0x30],
  "7": [0x01, 0x71, 0x09, 0x05, 0x03],
  "8": [0x36, 0x49, 0x49, 0x49, 0x36],
  "9": [0x06, 0x49, 0x49, 0x29, 0x1e],
  ":": [0x00, 0x36, 0x36, 0x00, 0x00],
  ";": [0x00, 0x56, 0x36, 0x00, 0x00],
  "<": [0x08, 0x14, 0x22, 0x41, 0x00],
  "=": [0x14, 0x14, 0x14, 0x14, 0x14],
  ">": [0x00, 0x41, 0x22, 0x14, 0x08],
  "?": [0x02, 0x01, 0x51, 0x09, 0x06],
  "@": [0x32, 0x49, 0x79, 0x41, 0x3e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e],
  B: [0x7f, 0x49, 0x49, 0x49, 0x36],
  C: [0x3e, 0x41, 0x41, 0x41, 0x22],
  D: [0x7f, 0x41, 0x41, 0x22, 0x1c],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41],
  F: [0x7f, 0x09, 0x09, 0x09, 0x01],
  G: [0x3e, 0x41, 0x49, 0x49, 0x7a],
  H: [0x7f, 0x08, 0x08, 0x08, 0x7f],
  I: [0x00, 0x41, 0x7f, 0x41, 0x00],
  J: [0x20, 0x40, 0x41, 0x3f, 0x01],
  K: [0x7f, 0x08, 0x14, 0x22, 0x41],
  L: [0x7f, 0x40, 0x40, 0x40, 0x40],
  M: [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  N: [0x7f, 0x04, 0x08, 0x10, 0x7f],
  O: [0x3e, 0x41, 0x41, 0x41, 0x3e],
  P: [0x7f, 0x09, 0x09, 0x09, 0x06],
  Q: [0x3e, 0x41, 0x51, 0x21, 0x5e],
  R: [0x7f, 0x09, 0x19, 0x29, 0x46],
  S: [0x46, 0x49, 0x49, 0x49, 0x31],
  T: [0x01, 0x01, 0x7f, 0x01, 0x01],
  U: [0x3f, 0x40, 0x40, 0x40, 0x3f],
  V: [0x1f, 0x20, 0x40, 0x20, 0x1f],
  W: [0x3f, 0x40, 0x38, 0x40, 0x3f],
  X: [0x63, 0x14, 0x08, 0x14, 0x63],
  Y: [0x07, 0x08, 0x70, 0x08, 0x07],
  Z: [0x61, 0x51, 0x49, 0x45, 0x43],
};

/** Kolommen (14 bits, bit 0 = onderste punt) voor een tekst. */
export function hellColumns(text: string): number[] {
  const cols: number[] = [];
  for (const ch0 of text.toUpperCase()) {
    const ch = ch0 === "\n" ? " " : ch0;
    const glyph = FONT[ch] ?? FONT["?"];
    for (const g of glyph) {
      // rij r (0 = boven) → punten 2(6−r) en 2(6−r)+1 van onder geteld
      let c = 0;
      for (let r = 0; r < 7; r++) if (g & (1 << r)) c |= 0b11 << (2 * (6 - r));
      cols.push(c);
    }
    cols.push(0, 0); // ruimte tussen de tekens
  }
  return cols;
}

// ── Zenden ─────────────────────────────────────────────────────────────

/** Audio (48 kHz) voor een tekst op toon `hz` (FSK: midden tussen de tonen). */
export function hellModulate(text: string, m: HellMode, hz: number, rate = 48000): Float32Array {
  // korte voor- en naloop met lege kolommen
  const cols = [0, 0, ...hellColumns(text), 0, 0];
  const pxSec = 1 / (m.colRate * ROWS);
  const total = Math.ceil(cols.length * ROWS * pxSec * rate);
  const out = new Float32Array(total);
  // punten als reeks 0/1
  const dots: number[] = [];
  for (const c of cols) for (let r = 0; r < ROWS; r++) dots.push((c >> r) & 1);
  const pxSamples = pxSec * rate;
  let phase = 0;
  if (m.fsk) {
    for (let i = 0; i < total; i++) {
      const d = dots[Math.min(dots.length - 1, Math.floor(i / pxSamples))];
      const f = hz + (d ? m.shift / 2 : -m.shift / 2);
      phase += (2 * Math.PI * f) / rate;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
      out[i] = 0.8 * Math.sin(phase);
    }
    return out;
  }
  // AM: amplitude per punt, bij elke overgang een verhoogde-cosinusflank
  const edge = Math.max(1, Math.round((m.edgeMs / 1000) * rate));
  const smooth = new Float32Array(total);
  for (let i = 0; i < total; i++) smooth[i] = dots[Math.min(dots.length - 1, Math.floor(i / pxSamples))];
  for (let d = 1; d < dots.length; d++) {
    if (dots[d] === dots[d - 1]) continue;
    const b = Math.round(d * pxSamples);
    const from = dots[d - 1];
    const to = dots[d];
    for (let k = 0; k < edge; k++) {
      const i = b - (edge >> 1) + k;
      if (i < 0 || i >= total) continue;
      smooth[i] = from + (to - from) * (0.5 - 0.5 * Math.cos((Math.PI * (k + 0.5)) / edge));
    }
  }
  const w = (2 * Math.PI * hz) / rate;
  for (let i = 0; i < total; i++) {
    out[i] = 0.8 * smooth[i] * Math.sin(phase);
    phase += w;
    if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
  }
  return out;
}

export function sendHell(engine: EngineClient, text: string, m: HellMode, hz: number) {
  return playToAir(engine, hellModulate(text, m, hz), { label: m.name, tailMs: 60 });
}

// ── Ontvangen ──────────────────────────────────────────────────────────

/** Eenvoudig eerste-orde-laagdoorlaat, twee keer na elkaar (≈ 2e orde). */
class Lp2 {
  private a: number;
  private y1 = 0;
  private y2 = 0;
  constructor(fc: number, fs: number) {
    this.a = 1 - Math.exp((-2 * Math.PI * fc) / fs);
  }
  step(x: number) {
    this.y1 += this.a * (x - this.y1);
    this.y2 += this.a * (this.y1 - this.y2);
    return this.y2;
  }
}

export class HellDecoder {
  m: HellMode;
  hz: number;
  /** aangeroepen per ontvangen kolom: ROWS waarden 0…1, index 0 = onderaan */
  onColumn: (col: Float32Array) => void = () => {};
  /** zwart/wit omkeren (FSK) */
  reverse = false;
  private rate: number;
  private ph1 = 0;
  private ph2 = 0;
  private iA: Lp2;
  private qA: Lp2;
  private iB: Lp2;
  private qB: Lp2;
  private acc = 0;
  private accN = 0;
  private pos = 0; // fractionele positie binnen een punt
  private col = new Float32Array(ROWS);
  private row = 0;
  private peak = 1e-6;
  private floor = 0;

  constructor(m: HellMode, hz: number, rate = 48000) {
    this.m = m;
    this.hz = hz;
    this.rate = rate;
    const bw = Math.max(15, m.rxBw / 2);
    this.iA = new Lp2(bw, rate);
    this.qA = new Lp2(bw, rate);
    this.iB = new Lp2(bw, rate);
    this.qB = new Lp2(bw, rate);
  }

  process(x: Float32Array) {
    const m = this.m;
    const pxPerSample = (m.colRate * ROWS) / this.rate;
    const fA = m.fsk ? this.hz + m.shift / 2 : this.hz;
    const fB = this.hz - m.shift / 2;
    const wA = (2 * Math.PI * fA) / this.rate;
    const wB = (2 * Math.PI * fB) / this.rate;
    for (let k = 0; k < x.length; k++) {
      this.ph1 += wA;
      if (this.ph1 > 2 * Math.PI) this.ph1 -= 2 * Math.PI;
      const a = Math.hypot(this.iA.step(x[k] * Math.cos(this.ph1)), this.qA.step(x[k] * Math.sin(this.ph1)));
      let v = a;
      if (m.fsk) {
        this.ph2 += wB;
        if (this.ph2 > 2 * Math.PI) this.ph2 -= 2 * Math.PI;
        const b = Math.hypot(this.iB.step(x[k] * Math.cos(this.ph2)), this.qB.step(x[k] * Math.sin(this.ph2)));
        v = (a - b) / (a + b + 1e-9); // −1 … 1
      }
      this.acc += v;
      this.accN++;
      this.pos += pxPerSample;
      if (this.pos < 1) continue;
      this.pos -= 1;
      this.dot(this.acc / this.accN);
      this.acc = 0;
      this.accN = 0;
    }
  }

  private dot(v: number) {
    let lvl: number;
    if (this.m.fsk) lvl = (v + 1) / 2;
    else {
      // AGC: piek langzaam laten zakken, ruisvloer volgen
      this.peak = Math.max(v, this.peak * 0.9995);
      this.floor = 0.999 * this.floor + 0.001 * Math.min(v, this.peak * 0.5);
      lvl = (v - this.floor) / (this.peak - this.floor + 1e-9);
    }
    if (this.reverse) lvl = 1 - lvl;
    this.col[this.row] = Math.max(0, Math.min(1, lvl));
    if (++this.row >= ROWS) {
      this.row = 0;
      this.onColumn(this.col.slice());
    }
  }
}

/** Test: tekst → audio (met ruis) → kolommen; geeft de gemiddelde fout per punt (0…1). */
export function hellLoopback(id: HellModeId, text = "CQ PE5JW TEST", noise = 0): number {
  const m = hellMode(id);
  const audio = hellModulate(text, m, 1000);
  let seed = 9;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  if (noise > 0)
    for (let i = 0; i < audio.length; i++) {
      const u = rnd() || 1e-9;
      audio[i] += noise * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    }
  const want = [0, 0, ...hellColumns(text), 0, 0];
  const got: Float32Array[] = [];
  const d = new HellDecoder(m, 1000);
  d.onColumn = (c) => got.push(c);
  for (let i = 0; i < audio.length; i += 960) d.process(audio.subarray(i, i + 960));
  // vergelijken met een verschuiving van max. 1 punt (filtervertraging)
  const flat = got.flatMap((c) => Array.from(c));
  const ref = want.flatMap((c) => Array.from({ length: ROWS }, (_, r) => (c >> r) & 1));
  let best = 1;
  for (let sh = 0; sh <= 3; sh++) {
    let e = 0;
    let n = 0;
    for (let i = 2 * ROWS; i < ref.length - 2 * ROWS; i++) {
      const g = flat[i + sh];
      if (g === undefined) continue;
      e += Math.abs((g > 0.5 ? 1 : 0) - ref[i]);
      n++;
    }
    if (n) best = Math.min(best, e / n);
  }
  return best;
}

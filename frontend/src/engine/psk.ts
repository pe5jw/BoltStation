// PSK31 (BPSK, 31,25 Bd): zenden en ontvangen in BoltStation.
//  - Zenden: varicode → bits ("0" = faseomkering, "1" = geen omkering), cosinus-
//    vormige overgangen, als audio (AFSK) via playToAir, net als RTTY.
//  - Ontvangen: mengen naar basisband op de gekozen toon, laagdoorlaat (matched
//    filter), symboolklok op het amplitudemaximum, differentiële detectie,
//    varicode terug naar tekst, AFC en een kwaliteitsmaat voor de squelch.
// Varicode-tabel: de standaard van G3PLX (zelfde als fldigi e.a.).

import type { EngineClient } from "./client";
import { playToAir } from "./txaudio";

import { T } from "../i18n";
export const PSK_BAUD = 31.25;

/** Varicode per ASCII-teken 0…127. */
export const VARICODE: string[] = [
  "1010101011", "1011011011", "1011101101", "1101110111", "1011101011", "1101011111", "1011101111", "1011111101",
  "1011111111", "11101111", "11101", "1101101111", "1011011101", "11111", "1101110101", "1110101011",
  "1011110111", "1011110101", "1110101101", "1110101111", "1101011011", "1101101011", "1101101101", "1101010111",
  "1101111011", "1101111101", "1110110111", "1101010101", "1101011101", "1110111011", "1011111011", "1101111111",
  "1", "111111111", "101011111", "111110101", "111011011", "1011010101", "1010111011", "101111111",
  "11111011", "11110111", "101101111", "111011111", "1110101", "110101", "1010111", "110101111",
  "10110111", "10111101", "11101101", "11111111", "101110111", "101011011", "101101011", "110101101",
  "110101011", "110110111", "11110101", "110111101", "111101101", "1010101", "111010111", "1010101111",
  "1010111101", "1111101", "11101011", "10101101", "10110101", "1110111", "11011011", "11111101",
  "101010101", "1111111", "111111101", "101111101", "11010111", "10111011", "11011101", "10101011",
  "11010101", "111011101", "10101111", "1101111", "1101101", "101010111", "110110101", "101011101",
  "101110101", "101111011", "1010101101", "111110111", "111101111", "111111011", "1010111111", "101101101",
  "1011011111", "1011", "1011111", "101111", "101101", "11", "111101", "1011011",
  "101011", "1101", "111101011", "10111111", "11011", "111011", "1111", "111",
  "111111", "110111111", "10101", "10111", "101", "110111", "1111011", "1101011",
  "11011111", "1011101", "111010101", "1010110111", "110111011", "1010110101", "1011010111", "1110110101",];
const DECODE = new Map(VARICODE.map((c, i) => [c, i]));

export interface PskSettings {
  /** squelch 0…1 (kwaliteit) */
  squelch: number;
  afc: boolean;
}
export const DEFAULT_PSK: PskSettings = { squelch: 0.35, afc: true };
const KEY = "boltstation.psk";
export function loadPsk(): PskSettings {
  try {
    return { ...DEFAULT_PSK, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULT_PSK;
  }
}
export function savePsk(s: PskSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* niet erg */
  }
}
export const PSK_MACRO_KEY = "boltstation.pskMacros";

// ── Zenden ─────────────────────────────────────────────────────────────

/** Bits voor een tekst, met voorloop (omkeringen) en naloop (draaggolf). */
export function pskBits(text: string): number[] {
  const bits: number[] = new Array(32).fill(0); // voorloop: 32 omkeringen
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    const v = code < 128 ? VARICODE[code] : undefined;
    if (!v) continue;
    for (const b of v) bits.push(b === "1" ? 1 : 0);
    bits.push(0, 0); // tekenscheiding
  }
  for (let i = 0; i < 32; i++) bits.push(1); // naloop: ongemoduleerde draaggolf
  return bits;
}

/** Audio (48 kHz) voor een tekst op toon `hz`. */
export function pskModulate(text: string, hz: number, rate = 48000): Float32Array {
  const bits = pskBits(text);
  const sps = Math.round(rate / PSK_BAUD); // 1536
  const out = new Float32Array((bits.length + 1) * sps);
  let sign = 1;
  let phase = 0;
  const w = (2 * Math.PI * hz) / rate;
  for (let k = 0; k <= bits.length; k++) {
    // symbool 0: opkomen vanaf 0; daarna per bit omkeren of niet; laatste: afloop naar 0
    const first = k === 0;
    const last = k === bits.length;
    const rev = !first && !last && bits[k] === 0;
    const from = first ? 0 : sign;
    const to = last ? 0 : rev ? -sign : sign;
    for (let i = 0; i < sps; i++) {
      const t = i / sps;
      const a = from === to ? from : (from + to) / 2 + ((from - to) / 2) * Math.cos(Math.PI * t);
      out[k * sps + i] = 0.8 * a * Math.sin(phase);
      phase += w;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
    }
    if (!first && !last) sign = to;
    else if (first) sign = 1;
  }
  return out;
}

/** Tekst zenden op de PSK-toon (audio-Hz). */
export function sendPsk(engine: EngineClient, text: string, toneHz: number) {
  return playToAir(engine, pskModulate(text, toneHz), { label: T("PSK31"), tailMs: 60 });
}

// ── Ontvangen ──────────────────────────────────────────────────────────

const DEC = 16; // 48 kHz → 3 kHz
const SPS = 96; // monsters per symbool op 3 kHz

export class PskDecoder {
  hz: number;
  /** de gekozen toon; de AFC blijft binnen ±30 Hz hiervan */
  base: number;
  private rate: number;
  private ph = 0;
  // decimatie (gemiddelde over DEC monsters)
  private accI = 0;
  private accQ = 0;
  private n = 0;
  // matched filter (Hann over één symbool)
  private bufI = new Float32Array(SPS);
  private bufQ = new Float32Array(SPS);
  private win = Float32Array.from({ length: SPS }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / SPS));
  private bi = 0;
  // symboolklok
  private energy = new Float32Array(SPS);
  private clk = 0;
  private prevI = 0;
  private prevQ = 0;
  // varicode
  private shift = "";
  private zeros = 0;
  /** kwaliteit 0…1 (gemiddelde van cos(2·faseverschil)) */
  quality = 0;
  /** gemeten frequentiefout (Hz), voor AFC */
  freqErr = 0;
  afc = true;
  squelch = 0.35;
  onChar: (c: string) => void = () => {};

  constructor(hz: number, rate = 48000) {
    this.hz = hz;
    this.base = hz;
    this.rate = rate;
  }
  setTone(hz: number) {
    this.hz = hz;
    this.base = hz;
    this.freqErr = 0;
  }

  process(x: Float32Array) {
    const tw = 2 * Math.PI;
    for (let k = 0; k < x.length; k++) {
      this.ph += (tw * this.hz) / this.rate;
      if (this.ph > tw) this.ph -= tw;
      this.accI += x[k] * Math.cos(this.ph);
      this.accQ -= x[k] * Math.sin(this.ph);
      if (++this.n < DEC) continue;
      this.n = 0;
      this.sample(this.accI / DEC, this.accQ / DEC);
      this.accI = 0;
      this.accQ = 0;
    }
  }

  private sample(i0: number, q0: number) {
    this.bufI[this.bi] = i0;
    this.bufQ[this.bi] = q0;
    this.bi = (this.bi + 1) % SPS;
    // matched filter: Hann-gewogen som over het laatste symbool
    let I = 0;
    let Q = 0;
    for (let j = 0; j < SPS; j++) {
      const idx = (this.bi + j) % SPS;
      I += this.bufI[idx] * this.win[j];
      Q += this.bufQ[idx] * this.win[j];
    }
    // AFC: z² heeft geen faseomkeringen meer; de draaiing van z² tussen twee
    // monsters is 2× de frequentiefout (meetbaar tot ver buiten ±15 Hz)
    const zr = I * I - Q * Q;
    const zi = 2 * I * Q;
    this.afcR = 0.995 * this.afcR + 0.005 * (zr * this.pz2r + zi * this.pz2i);
    this.afcI = 0.995 * this.afcI + 0.005 * (zi * this.pz2r - zr * this.pz2i);
    this.pz2r = zr;
    this.pz2i = zi;
    // symboolklok: amplitude per positie binnen het symbool, langzaam gemiddeld
    const pos = this.clk % SPS;
    this.energy[pos] = 0.97 * this.energy[pos] + 0.03 * Math.hypot(I, Q);
    this.clk++;
    if (pos !== this.best()) return;
    this.symbol(I, Q);
  }

  private afcR = 0;
  private afcI = 0;
  private pz2r = 0;
  private pz2i = 0;
  private bestPos = 0;
  private bestAge = 0;
  private best() {
    // het maximum niet elk monster herberekenen
    if (++this.bestAge >= SPS) {
      this.bestAge = 0;
      let m = 0;
      for (let j = 1; j < SPS; j++) if (this.energy[j] > this.energy[m]) m = j;
      this.bestPos = m;
    }
    return this.bestPos;
  }

  private symbol(I: number, Q: number) {
    // differentieel: z_k · conj(z_{k−1})
    const dr = I * this.prevI + Q * this.prevQ;
    const di = Q * this.prevI - I * this.prevQ;
    this.prevI = I;
    this.prevQ = Q;
    const ang = Math.atan2(di, dr);
    const bit = Math.cos(ang) > 0 ? 1 : 0;
    // kwaliteit: cos(2φ) is 1 bij zuivere 0°/180°
    this.quality = 0.9 * this.quality + 0.1 * Math.cos(2 * ang);
    // AFC (zie sample): frequentiefout uit de draaiing van z²
    const df = (Math.atan2(this.afcI, this.afcR) / (4 * Math.PI)) * (this.rate / DEC);
    this.freqErr = df;
    if (this.afc && Math.hypot(I, Q) > 1e-6) this.hz = Math.min(this.base + 30, Math.max(this.base - 30, this.hz + 0.15 * df));
    this.bit(bit);
  }

  private bit(b: number) {
    if (b === 0) {
      this.zeros++;
      if (this.zeros === 2 && this.shift.length > 0) {
        // twee nullen: einde teken (de eerste nul hoort niet bij de code)
        const code = this.shift.slice(0, -1);
        this.shift = "";
        const c = DECODE.get(code);
        if (c !== undefined && this.quality >= this.squelch) {
          if (c === 10 || c === 13) this.onChar("\n");
          else if (c >= 32 || c === 9) this.onChar(String.fromCharCode(c));
        }
        return;
      }
      if (this.zeros >= 2) return; // in de pauze tussen tekens
      this.shift += "0";
      return;
    }
    this.zeros = 0;
    this.shift += "1";
    if (this.shift.length > 12) this.shift = ""; // geen geldige code: opnieuw
  }
}

/** Zenden en weer decoderen, voor tests: tekst → audio (met ruis en frequentiefout) → tekst. */
export function pskLoopback(text: string, toneHz = 1000, offsetHz = 0, noise = 0): string {
  const audio = pskModulate(text, toneHz + offsetHz);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  if (noise > 0)
    for (let i = 0; i < audio.length; i++) {
      const u = rnd() || 1e-9;
      audio[i] += noise * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    }
  const d = new PskDecoder(toneHz);
  d.squelch = -1;
  let out = "";
  d.onChar = (c) => (out += c);
  for (let i = 0; i < audio.length; i += 960) d.process(audio.subarray(i, i + 960));
  return out;
}

// ── Macro's (gedeeld door het PSK31-venster en de F-toetsen) ──
export const DEFAULT_PSK_MACROS = [
  "CQ CQ CQ de {MYCALL} {MYCALL} {MYCALL} pse k",
  "{CALL} de {MYCALL} ",
  "{CALL} de {MYCALL} tnx for the call, ur rst 599 599 name {NAME} qth {QTH} loc {LOC} ",
  "{CALL} de {MYCALL} tnx for the qso 73 {CALL} de {MYCALL} sk",
  "",
  "",
  "",
  "",
];
const OLD_F3 = "{CALL} de {MYCALL} tnx for the call, ur rst 599 599 name  qth ";
export function loadPskMacros(): string[] {
  try {
    const m = JSON.parse(localStorage.getItem(PSK_MACRO_KEY) ?? "null");
    if (!(Array.isArray(m) && m.length === 8)) return DEFAULT_PSK_MACROS;
    return m.map((x: string, i: number) => (x === OLD_F3 ? DEFAULT_PSK_MACROS[i] : x));
  } catch {
    return DEFAULT_PSK_MACROS;
  }
}

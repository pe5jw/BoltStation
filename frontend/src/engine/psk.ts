// PSK31 (BPSK, 31,25 Bd): zenden en ontvangen in BoltStation.
//  - Zenden: varicode → bits ("0" = faseomkering, "1" = geen omkering), cosinus-
//    vormige overgangen, als audio (AFSK) via playToAir, net als RTTY.
//  - Ontvangen: mengen naar basisband op de gekozen toon, laagdoorlaat (matched
//    filter), symboolklok op het amplitudemaximum, differentiële detectie,
//    varicode terug naar tekst, AFC en een kwaliteitsmaat voor de squelch.
// Varicode-tabel: de standaard van G3PLX (zelfde als fldigi e.a.).

import type { EngineClient } from "./client";
import { playToAir } from "./txaudio";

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

export type PskModeId = "bpsk31" | "bpsk63" | "bpsk125" | "qpsk31";
export interface PskMode {
  id: PskModeId;
  name: string;
  baud: number;
  qpsk: boolean;
}
export const PSK_MODES: PskMode[] = [
  { id: "bpsk31", name: "PSK31", baud: 31.25, qpsk: false },
  { id: "bpsk63", name: "PSK63", baud: 62.5, qpsk: false },
  { id: "bpsk125", name: "PSK125", baud: 125, qpsk: false },
  { id: "qpsk31", name: "QPSK31", baud: 31.25, qpsk: true },
];
export const pskMode = (id: PskModeId | undefined) => PSK_MODES.find((m) => m.id === id) ?? PSK_MODES[0];

export interface PskSettings {
  /** squelch 0…1 (kwaliteit) */
  squelch: number;
  afc: boolean;
  mode: PskModeId;
}
export const DEFAULT_PSK: PskSettings = { squelch: 0.35, afc: true, mode: "bpsk31" };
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

// QPSK (zoals fldigi/G3PLX): convolutiecode K=5, polynomen 0x17 en 0x19;
// encoderuitgang → fasesprong: 0 = 180°, 1 = +90°, 2 = 0°, 3 = −90°.
const K_MASK = 31;
const parity = (v: number) => {
  let p = 0;
  for (; v; v &= v - 1) p ^= 1;
  return p;
};
const ENC = Array.from({ length: 32 }, (_, i) => parity(0x17 & i) | (parity(0x19 & i) << 1));
const QPSK_STEP: [number, number][] = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
/** fasesprong (rad) per encodersymbool */
const QPSK_ANGLE = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];

/** Varicode-bits van een tekst (met de twee nullen tussen de tekens). */
function varicodeBits(text: string): number[] {
  const bits: number[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    const v = code < 128 ? VARICODE[code] : undefined;
    if (!v) continue;
    for (const b of v) bits.push(b === "1" ? 1 : 0);
    bits.push(0, 0);
  }
  return bits;
}

/**
 * Audio (48 kHz) voor een tekst op toon `hz`. `reverse` = fasedraaiing
 * omkeren (QPSK in LSB/DIGL, zodat het signaal in de lucht klopt).
 */
export function pskModulate(text: string, hz: number, rate = 48000, mode: PskMode = PSK_MODES[0], reverse = false): Float32Array {
  // fasesprongen als complexe stappen
  const steps: [number, number][] = [];
  if (!mode.qpsk) {
    for (const b of pskBits(text)) steps.push(b ? [1, 0] : [-1, 0]);
  } else {
    for (let i = 0; i < 32; i++) steps.push(QPSK_STEP[0]); // voorloop: omkeringen
    let sh = 0;
    const enc = (bit: number) => {
      sh = ((sh << 1) | bit) & K_MASK;
      const st = QPSK_STEP[ENC[sh]];
      steps.push(reverse ? [st[0], -st[1]] : st);
    };
    for (const b of varicodeBits(text)) enc(b);
    for (let i = 0; i < 48; i++) enc(0); // naloop: encoder leegmaken (Viterbi kijkt 32 bits terug)
  }
  const sps = Math.round(rate / mode.baud);
  const out = new Float32Array((steps.length + 2) * sps);
  let ci = 1; // huidig symbool (complex)
  let cq = 0;
  let phase = 0;
  const w = (2 * Math.PI * hz) / rate;
  let o = 0;
  const seg = (fi: number, fq: number, ti: number, tq: number) => {
    for (let i = 0; i < sps; i++) {
      const b = 0.5 - 0.5 * Math.cos((Math.PI * i) / sps);
      const a = 1 - b;
      const I = a * fi + b * ti;
      const Q = a * fq + b * tq;
      out[o++] = 0.8 * (I * Math.cos(phase) + Q * Math.sin(phase));
      phase += w;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
    }
  };
  seg(0, 0, ci, cq); // opkomen
  for (const [si, sq] of steps) {
    const ni = ci * si - cq * sq;
    const nq = ci * sq + cq * si;
    seg(ci, cq, ni, nq);
    ci = ni;
    cq = nq;
  }
  seg(ci, cq, 0, 0); // afloop
  return out.subarray(0, o);
}

/** Tekst zenden op de PSK-toon (audio-Hz). */
export function sendPsk(engine: EngineClient, text: string, toneHz: number, mode: PskMode = PSK_MODES[0], reverse = false) {
  return playToAir(engine, pskModulate(text, toneHz, 48000, mode, reverse), { label: mode.name, tailMs: 60 });
}

// ── Ontvangen ──────────────────────────────────────────────────────────

const DEC = 16; // 48 kHz → 3 kHz

/** Viterbi-decoder voor de QPSK-code (K=5, 16 toestanden), zachte beslissingen. */
class Viterbi {
  private metric = new Float64Array(16);
  private next = new Float64Array(16);
  private hist: Uint8Array[] = [];
  private depth = 32;
  constructor() {
    this.metric.fill(-1e9);
    this.metric[0] = 0;
  }
  /** m[s] = hoe goed encodersymbool s past (hoger = beter). Geeft een bit (vertraagd) of −1. */
  step(m: number[]): number {
    const dec = new Uint8Array(16);
    for (let ns = 0; ns < 16; ns++) {
      const b = ns & 1;
      let best = -Infinity;
      let top = 0;
      for (let t = 0; t < 2; t++) {
        const s = (ns >> 1) | (t << 3);
        const full = ((s << 1) | b) & K_MASK;
        const v = this.metric[s] + m[ENC[full]];
        if (v > best) {
          best = v;
          top = t;
        }
      }
      this.next[ns] = best;
      dec[ns] = top;
    }
    // normaliseren
    let mx = -Infinity;
    for (let i = 0; i < 16; i++) mx = Math.max(mx, this.next[i]);
    for (let i = 0; i < 16; i++) this.metric[i] = this.next[i] - mx;
    this.hist.push(dec);
    if (this.hist.length < this.depth) return -1;
    // terugzoeken vanaf de beste toestand
    let st = 0;
    for (let i = 1; i < 16; i++) if (this.metric[i] > this.metric[st]) st = i;
    for (let k = this.hist.length - 1; k > 0; k--) st = (st >> 1) | (this.hist[k][st] << 3);
    const bit = st & 1;
    this.hist.shift();
    return bit;
  }
}

export class PskDecoder {
  hz: number;
  readonly mode: PskMode;
  /** QPSK in LSB/DIGL: fasedraaiing omkeren */
  reverse = false;
  private sps: number;
  private vit = new Viterbi();
  /** de gekozen toon; de AFC blijft binnen ±30 Hz hiervan */
  base: number;
  private rate: number;
  private ph = 0;
  // decimatie (gemiddelde over DEC monsters)
  private accI = 0;
  private accQ = 0;
  private n = 0;
  // matched filter (Hann over één symbool)
  private bufI: Float32Array;
  private bufQ: Float32Array;
  private win: Float32Array;
  private bi = 0;
  // symboolklok
  private energy: Float32Array;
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

  constructor(hz: number, rate = 48000, mode: PskMode = PSK_MODES[0]) {
    this.hz = hz;
    this.base = hz;
    this.rate = rate;
    this.mode = mode;
    const sps = Math.round(rate / DEC / mode.baud); // 96 / 48 / 24
    this.sps = sps;
    this.bufI = new Float32Array(sps);
    this.bufQ = new Float32Array(sps);
    this.win = Float32Array.from({ length: sps }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / sps));
    this.energy = new Float32Array(sps);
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
    const SPS = this.sps;
    this.bi = (this.bi + 1) % SPS;
    // matched filter: Hann-gewogen som over het laatste symbool
    let I = 0;
    let Q = 0;
    for (let j = 0; j < SPS; j++) {
      const idx = (this.bi + j) % SPS;
      I += this.bufI[idx] * this.win[j];
      Q += this.bufQ[idx] * this.win[j];
    }
    // AFC: z² (BPSK) of z⁴ (QPSK) heeft geen fasesprongen meer; de draaiing
    // daarvan tussen twee monsters is 2× (4×) de frequentiefout
    let zr = I * I - Q * Q;
    let zi = 2 * I * Q;
    if (this.mode.qpsk) {
      const r2 = zr * zr - zi * zi;
      zi = 2 * zr * zi;
      zr = r2;
    }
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
    const SPS = this.sps;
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
    const qp = this.mode.qpsk;
    // kwaliteit: cos(2φ) (BPSK) of cos(4φ) (QPSK) is 1 bij zuivere fasesprongen
    this.quality = 0.9 * this.quality + 0.1 * Math.cos((qp ? 4 : 2) * ang);
    // AFC (zie sample): frequentiefout uit de draaiing van z² / z⁴
    const df = (Math.atan2(this.afcI, this.afcR) / (2 * Math.PI * (qp ? 4 : 2))) * (this.rate / DEC);
    this.freqErr = df;
    if (this.afc && Math.hypot(I, Q) > 1e-6) this.hz = Math.min(this.base + 30, Math.max(this.base - 30, this.hz + 0.15 * df));
    if (!qp) {
      this.bit(Math.cos(ang) > 0 ? 1 : 0);
      return;
    }
    // QPSK: de zender rekent met I·cos + Q·sin, hier gemeten als het
    // complex toegevoegde; LSB draait de richting nog eens om
    const d = this.reverse ? ang : -ang;
    const b = this.vit.step(QPSK_ANGLE.map((t) => Math.cos(d - t)));
    if (b >= 0) this.bit(b);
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
export function pskLoopback(text: string, toneHz = 1000, offsetHz = 0, noise = 0, mode: PskMode = PSK_MODES[0], reverse = false): string {
  const audio = pskModulate(text, toneHz + offsetHz, 48000, mode, reverse);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  if (noise > 0)
    for (let i = 0; i < audio.length; i++) {
      const u = rnd() || 1e-9;
      audio[i] += noise * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    }
  const d = new PskDecoder(toneHz, 48000, mode);
  d.reverse = reverse;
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

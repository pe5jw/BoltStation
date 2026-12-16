// SSTV (slow-scan tv): zenden en ontvangen in BoltStation.
//  - Modes: Martin M1/M2, Scottie S1/S2/DX, Robot 36/72, PD 50/90/120/180.
//  - Frequenties: sync 1200 Hz, zwart 1500 Hz, wit 2300 Hz; VIS-kop (1900/1200,
//    bits 1100 = 1, 1300 = 0, LSB eerst, even pariteit) zoals MMSSTV en QSSTV.
//  - Ontvangen: FM-demodulatie (complex mengen rond 1900 Hz, laagdoorlaat,
//    faseverschil) op 12 kHz; VIS herkennen; per lijn de sync zoeken en met een
//    rechte lijn door de gevonden syncs de scheefheid (klokverschil) rechtzetten.
//  - Kleur: RGB (Martin, Scottie) of Y/R-Y/B-Y (Robot, PD).

import type { EngineClient } from "./client";
import { playToAir } from "./txaudio";

export type SstvModeId = "M1" | "M2" | "S1" | "S2" | "SDX" | "R36" | "R72" | "PD50" | "PD90" | "PD120" | "PD180";

type Ch = "R" | "G" | "B" | "Y" | "RY" | "BY" | "Y0" | "Y1" | "C";
interface Comp {
  ch: Ch;
  /** begin t.o.v. het begin van de sync (ms; negatief bij Scottie) */
  start: number;
  dur: number;
}
/** Een stuk zonder beeld (sync, scheiding, porch) voor de encoder, t.o.v. het begin van de sync. */
interface Tone {
  start: number;
  dur: number;
  hz: number | ((line: number) => number);
}
export interface SstvMode {
  id: SstvModeId;
  name: string;
  vis: number;
  width: number;
  /** beeldregels */
  height: number;
  /** scanlijnen (PD: twee beeldregels per scanlijn) */
  lines: number;
  lineMs: number;
  syncMs: number;
  /** tijd van het einde van de VIS tot de sync van scanlijn 0 (ms) */
  firstSyncMs: number;
  color: "rgb" | "robot36" | "ycc" | "pd";
  comps: Comp[];
  /** extra tonen per lijn (naast de sync), voor de encoder */
  tones: Tone[];
  /** eenmalige tonen vóór de eerste lijn (Scottie: begin-sync) */
  lead?: Tone[];
}

function martin(id: SstvModeId, name: string, vis: number, scan: number): SstvMode {
  const sep = 0.572;
  const g = 4.862 + sep;
  const b = g + scan + sep;
  const r = b + scan + sep;
  return {
    id, name, vis, width: 320, height: 256, lines: 256, lineMs: r + scan + sep, syncMs: 4.862, firstSyncMs: 0, color: "rgb",
    comps: [
      { ch: "G", start: g, dur: scan },
      { ch: "B", start: b, dur: scan },
      { ch: "R", start: r, dur: scan },
    ],
    tones: [
      { start: 4.862, dur: sep, hz: 1500 },
      { start: g + scan, dur: sep, hz: 1500 },
      { start: b + scan, dur: sep, hz: 1500 },
      { start: r + scan, dur: sep, hz: 1500 },
    ],
  };
}

function scottie(id: SstvModeId, name: string, vis: number, scan: number): SstvMode {
  const sep = 1.5;
  // volgorde per lijn: scheiding, groen, scheiding, blauw, sync, scheiding, rood
  return {
    id, name, vis, width: 320, height: 256, lines: 256, lineMs: 3 * sep + 3 * scan + 9, syncMs: 9,
    firstSyncMs: 9 + sep + scan + sep + scan, color: "rgb",
    comps: [
      { ch: "G", start: -(scan + sep + scan), dur: scan },
      { ch: "B", start: -scan, dur: scan },
      { ch: "R", start: 9 + sep, dur: scan },
    ],
    tones: [
      { start: -(scan + sep + scan + sep), dur: sep, hz: 1500 },
      { start: -(scan + sep), dur: sep, hz: 1500 },
      { start: 9, dur: sep, hz: 1500 },
    ],
    lead: [{ start: 0, dur: 9, hz: 1200 }],
  };
}

function pd(id: SstvModeId, name: string, vis: number, w: number, h: number, scan: number): SstvMode {
  const p = 20 + 2.08;
  return {
    id, name, vis, width: w, height: h, lines: h / 2, lineMs: p + 4 * scan, syncMs: 20, firstSyncMs: 0, color: "pd",
    comps: [
      { ch: "Y0", start: p, dur: scan },
      { ch: "RY", start: p + scan, dur: scan },
      { ch: "BY", start: p + 2 * scan, dur: scan },
      { ch: "Y1", start: p + 3 * scan, dur: scan },
    ],
    tones: [{ start: 20, dur: 2.08, hz: 1500 }],
  };
}

export const SSTV_MODES: SstvMode[] = [
  martin("M1", "Martin M1", 44, 146.432),
  martin("M2", "Martin M2", 40, 73.216),
  scottie("S1", "Scottie S1", 60, 138.24),
  scottie("S2", "Scottie S2", 56, 88.064),
  scottie("SDX", "Scottie DX", 76, 345.6),
  {
    id: "R36", name: "Robot 36", vis: 8, width: 320, height: 240, lines: 240, lineMs: 150, syncMs: 9, firstSyncMs: 0, color: "robot36",
    comps: [
      { ch: "Y", start: 12, dur: 88 },
      { ch: "C", start: 106, dur: 44 },
    ],
    tones: [
      { start: 9, dur: 3, hz: 1500 },
      { start: 100, dur: 4.5, hz: (n) => (n % 2 === 0 ? 1500 : 2300) },
      { start: 104.5, dur: 1.5, hz: 1900 },
    ],
  },
  {
    id: "R72", name: "Robot 72", vis: 12, width: 320, height: 240, lines: 240, lineMs: 300, syncMs: 9, firstSyncMs: 0, color: "ycc",
    comps: [
      { ch: "Y", start: 12, dur: 138 },
      { ch: "RY", start: 156, dur: 69 },
      { ch: "BY", start: 231, dur: 69 },
    ],
    tones: [
      { start: 9, dur: 3, hz: 1500 },
      { start: 150, dur: 4.5, hz: 1500 },
      { start: 154.5, dur: 1.5, hz: 1900 },
      { start: 225, dur: 4.5, hz: 2300 },
      { start: 229.5, dur: 1.5, hz: 1900 },
    ],
  },
  pd("PD50", "PD 50", 93, 320, 256, 91.52),
  pd("PD90", "PD 90", 99, 320, 256, 170.24),
  pd("PD120", "PD 120", 95, 640, 496, 121.6),
  pd("PD180", "PD 180", 96, 640, 496, 183.04),
];
export const sstvMode = (id: SstvModeId) => SSTV_MODES.find((m) => m.id === id)!;

/** Duur van een uitzending (s), VIS meegerekend. */
export function sstvSeconds(m: SstvMode): number {
  return (910 + m.firstSyncMs + m.lines * m.lineMs) / 1000;
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const toHz = (v: number) => 1500 + (800 * clamp255(v)) / 255;

// ── Zenden ─────────────────────────────────────────────────────────────

/**
 * Audio (48 kHz) voor een beeld. `rgba` is width × height van de mode
 * (ImageData.data), rij voor rij.
 */
export function sstvEncode(m: SstvMode, rgba: Uint8ClampedArray, rate = 48000): Float32Array {
  const totalMs = sstvSeconds(m) * 1000 + 50;
  const out = new Float32Array(Math.ceil((totalMs * rate) / 1000));
  let pos = 0; // in monsters (fractioneel)
  let phase = 0;
  let idx = 0;
  const tone = (hz: number, ms: number) => {
    pos += (ms * rate) / 1000;
    const end = Math.min(out.length, Math.round(pos));
    const w = (2 * Math.PI * hz) / rate;
    for (; idx < end; idx++) {
      out[idx] = 0.8 * Math.sin(phase);
      phase += w;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
    }
  };
  // VIS
  tone(1900, 300);
  tone(1200, 10);
  tone(1900, 300);
  tone(1200, 30);
  let ones = 0;
  for (let k = 0; k < 7; k++) {
    const bit = (m.vis >> k) & 1;
    ones += bit;
    tone(bit ? 1100 : 1300, 30);
  }
  tone(ones % 2 ? 1100 : 1300, 30); // even pariteit
  tone(1200, 30);

  const px = (x: number, y: number) => {
    const i = (Math.min(m.height - 1, y) * m.width + x) * 4;
    return [rgba[i], rgba[i + 1], rgba[i + 2]] as const;
  };
  const ycc = (x: number, y: number) => {
    const [r, g, b] = px(x, y);
    const Y = 0.299 * r + 0.587 * g + 0.114 * b;
    return { Y, RY: 128 + 0.713 * (r - Y), BY: 128 + 0.564 * (b - Y) };
  };
  const value = (ch: Ch, x: number, line: number): number => {
    switch (m.color) {
      case "rgb": {
        const [r, g, b] = px(x, line);
        return ch === "R" ? r : ch === "G" ? g : b;
      }
      case "robot36": {
        if (ch === "Y") return ycc(x, line).Y;
        // even lijnen R-Y, oneven B-Y (gemiddelde van het lijnpaar)
        const a = ycc(x, line & ~1);
        const b2 = ycc(x, (line & ~1) + 1);
        return line % 2 === 0 ? (a.RY + b2.RY) / 2 : (a.BY + b2.BY) / 2;
      }
      case "ycc": {
        const c = ycc(x, line);
        return ch === "Y" ? c.Y : ch === "RY" ? c.RY : c.BY;
      }
      case "pd": {
        const y0 = 2 * line;
        if (ch === "Y0") return ycc(x, y0).Y;
        if (ch === "Y1") return ycc(x, y0 + 1).Y;
        const a = ycc(x, y0);
        const b2 = ycc(x, y0 + 1);
        return ch === "RY" ? (a.RY + b2.RY) / 2 : (a.BY + b2.BY) / 2;
      }
    }
  };

  // De lijn als reeks stukken, gesorteerd op begintijd t.o.v. de sync.
  type Piece = { start: number; dur: number; render: (line: number) => void };
  const pieces: Piece[] = [
    { start: 0, dur: m.syncMs, render: () => tone(1200, m.syncMs) },
    ...m.tones.map((t) => ({ start: t.start, dur: t.dur, render: (n: number) => tone(typeof t.hz === "number" ? t.hz : t.hz(n), t.dur) })),
    ...m.comps.map((c) => ({
      start: c.start,
      dur: c.dur,
      render: (n: number) => {
        const d = c.dur / m.width;
        for (let x = 0; x < m.width; x++) tone(toHz(value(c.ch, x, n)), d);
      },
    })),
  ].sort((a, b) => a.start - b.start);
  for (const t of m.lead ?? []) tone(typeof t.hz === "number" ? t.hz : t.hz(0), t.dur);
  for (let n = 0; n < m.lines; n++) for (const p of pieces) p.render(n);
  return out.subarray(0, idx);
}

/** Beeld zenden. */
export function sendSstv(engine: EngineClient, m: SstvMode, rgba: Uint8ClampedArray) {
  return playToAir(engine, sstvEncode(m, rgba), { label: `SSTV ${m.name}`, tailMs: 100 });
}

// ── Ontvangen ──────────────────────────────────────────────────────────

const FS = 12000; // werkfrequentie van de decoder
const MS = FS / 1000;
const CENTER = 1900;

function lowpass(taps: number, cutoff: number, fs: number): Float32Array {
  const h = new Float32Array(taps);
  const mid = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - mid;
    const sinc = x === 0 ? (2 * cutoff) / fs : Math.sin((2 * Math.PI * cutoff * x) / fs) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}

export interface SstvStatus {
  state: "wacht" | "ontvangt";
  mode: SstvMode | null;
  line: number;
  /** gemeten scheefheid (ppm) */
  slantPpm: number;
}

export class SstvDecoder {
  /** afbeelding van de huidige ontvangst (RGBA), of null */
  image: ImageData | null = null;
  status: SstvStatus = { state: "wacht", mode: null, line: 0, slantPpm: 0 };
  onStart: (m: SstvMode) => void = () => {};
  onUpdate: () => void = () => {};
  onDone: (img: ImageData, m: SstvMode, complete: boolean) => void = () => {};

  private dec: number;
  // 48 → 12 kHz
  private lp1 = lowpass(63, 2800, 48000);
  private hist1: Float32Array;
  private h1 = 0;
  private dcount = 0;
  // FM-demodulator op 12 kHz
  private lp2 = lowpass(31, 1000, FS);
  private bufI = new Float32Array(31);
  private bufQ = new Float32Array(31);
  private h2 = 0;
  private ph = 0;
  private pI = 0;
  private pQ = 0;
  // frequentiespoor
  private n = 0; // aantal 12 kHz-monsters tot nu toe
  // VIS: 1 kHz-reeks (gemiddelde van 12 monsters), laatste 1 s
  private visRing = new Float32Array(1000);
  private visN = 0;
  private visAcc = 0;
  private visCnt = 0;
  private visCand: { score: number; mode: SstvMode; at: number; offset: number } | null = null;
  private visHold = 0;
  // beeld
  private track: Float32Array | null = null;
  private t0 = 0; // monsterindex (12 kHz) van het einde van de VIS
  private offset = 0; // frequentiefout uit de VIS-voorloop
  private syncs: { n: number; x: number }[] = [];
  private fitA = 0;
  private fitB = 0;
  private nextLine = 0;
  private missed = 0;
  manualMode: SstvMode | null = null;
  /** handmatige start: eerst de sync zoeken */
  private acquire = false;

  constructor(inRate = 48000) {
    this.dec = Math.max(1, Math.round(inRate / FS));
    this.hist1 = new Float32Array(this.lp1.length);
  }

  /** Ontvangst afbreken (beeld blijft zoals het is). */
  stop() {
    if (this.status.state === "ontvangt" && this.image && this.status.mode) this.onDone(this.image, this.status.mode, false);
    this.reset();
  }
  private reset() {
    this.track = null;
    this.syncs = [];
    this.status = { state: "wacht", mode: null, line: 0, slantPpm: 0 };
    this.visHold = this.n + FS; // 1 s geen nieuwe VIS
  }

  /** Zonder VIS starten in een gekozen mode (de sync wordt gezocht). */
  startManual(m: SstvMode) {
    this.begin(m, this.n, 0, true);
  }

  process(x: Float32Array) {
    for (let k = 0; k < x.length; k++) {
      // 48 → 12 kHz: laagdoorlaat, elke `dec`-de waarde
      this.hist1[this.h1] = x[k];
      this.h1 = (this.h1 + 1) % this.hist1.length;
      if (++this.dcount < this.dec) continue;
      this.dcount = 0;
      let y = 0;
      const L = this.lp1.length;
      for (let i = 0; i < L; i++) y += this.lp1[i] * this.hist1[(this.h1 + i) % L];
      this.sample(y);
    }
  }

  private sample(y: number) {
    // mengen naar basisband rond 1900 Hz
    this.ph += (2 * Math.PI * CENTER) / FS;
    if (this.ph > 2 * Math.PI) this.ph -= 2 * Math.PI;
    this.bufI[this.h2] = y * Math.cos(this.ph);
    this.bufQ[this.h2] = -y * Math.sin(this.ph);
    this.h2 = (this.h2 + 1) % 31;
    let I = 0;
    let Q = 0;
    for (let i = 0; i < 31; i++) {
      const j = (this.h2 + i) % 31;
      I += this.lp2[i] * this.bufI[j];
      Q += this.lp2[i] * this.bufQ[j];
    }
    const dr = I * this.pI + Q * this.pQ;
    const di = Q * this.pI - I * this.pQ;
    this.pI = I;
    this.pQ = Q;
    let f = CENTER + (Math.atan2(di, dr) * FS) / (2 * Math.PI);
    if (!(f > 900 && f < 2700)) f = f > 2700 ? 2700 : 900;
    const idx = this.n++;

    if (this.track) {
      const off = idx - this.t0;
      if (off >= 0 && off < this.track.length) this.track[off] = f - this.offset;
      this.decodeLines(off);
      if (this.track && off >= this.track.length - 1) this.finish(true);
      return;
    }
    // VIS
    this.visAcc += f;
    if (++this.visCnt >= MS) {
      this.visRing[this.visN++ % 1000] = this.visAcc / this.visCnt;
      this.visAcc = 0;
      this.visCnt = 0;
      if (this.visN >= 640 && idx > this.visHold) this.checkVis(idx);
    }
  }

  private visAt(msAgo: number) {
    return this.visRing[(this.visN - 1 - msAgo + 1000 * 4) % 1000];
  }
  private median(fromAgo: number, toAgo: number) {
    // mediaan van [toAgo, fromAgo) ms geleden (fromAgo > toAgo)
    const a: number[] = [];
    for (let t = toAgo; t < fromAgo; t++) a.push(this.visAt(t));
    a.sort((p, q) => p - q);
    return a[a.length >> 1];
  }

  private checkVis(idx: number) {
    // patroon dat nu eindigt: voorloop 1900 (300), start 1200, 8 bits (1100/1300), stop 1200; 30 ms per bit
    const lead = this.median(590, 310);
    const offset = lead - 1900;
    if (Math.abs(offset) > 120) return this.visFlush();
    const near = (v: number, hz: number, tol: number) => Math.abs(v - offset - hz) < tol;
    const start = this.median(295, 275);
    const stop = this.median(25, 5);
    if (!near(start, 1200, 70) || !near(stop, 1200, 70)) return this.visFlush();
    let code = 0;
    let ones = 0;
    let score = Math.abs(start - offset - 1200) + Math.abs(stop - offset - 1200);
    for (let k = 0; k < 8; k++) {
      const from = 270 - 30 * k;
      const v = this.median(from - 5, from - 25) - offset;
      if (Math.abs(v - 1100) < 70) {
        if (k < 7) code |= 1 << k;
        ones++;
        score += Math.abs(v - 1100);
      } else if (Math.abs(v - 1300) < 70) score += Math.abs(v - 1300);
      else return this.visFlush();
    }
    if (ones % 2 !== 0) return this.visFlush(); // even pariteit
    const mode = SSTV_MODES.find((m) => m.vis === code);
    if (!mode) return this.visFlush();
    if (!this.visCand || score < this.visCand.score) this.visCand = { score, mode, at: idx, offset };
    // nog even doorzoeken naar de best passende positie (± 15 ms)
    if (idx - this.visCand.at > 15 * MS) this.visFlush();
  }
  private visFlush() {
    const c = this.visCand;
    if (!c || this.n - 1 - c.at <= 15 * MS) return;
    this.visCand = null;
    this.begin(c.mode, c.at + 1, c.offset, false);
  }

  private begin(m: SstvMode, t0: number, offset: number, manual: boolean) {
    this.manualMode = null;
    this.t0 = t0;
    this.offset = offset;
    this.track = new Float32Array(Math.ceil((m.firstSyncMs + m.lines * m.lineMs + 400) * MS)).fill(1500);
    this.syncs = [];
    this.fitB = m.lineMs * MS;
    this.fitA = m.firstSyncMs * MS;
    this.acquire = manual;
    this.nextLine = 0;
    this.missed = 0;
    this.image = new ImageData(m.width, m.height);
    for (let i = 3; i < this.image.data.length; i += 4) this.image.data[i] = 255;
    this.status = { state: "ontvangt", mode: m, line: 0, slantPpm: 0 };
    this.onStart(m);
  }

  /** Begin van de sync van scanlijn n (monsters na t0) volgens de huidige schatting. */
  private syncPos(n: number) {
    return this.fitA + this.fitB * n;
  }

  private decodeLines(avail: number) {
    const m = this.status.mode!;
    const tr = this.track!;
    // handmatige start: eerst een sync vinden in de eerste lijnperiode
    if (this.acquire) {
      if (avail < this.fitB + m.syncMs * MS * 2) return;
      const p = this.findSync(0, this.fitB, m);
      if (!p) {
        // geen sync: venster opschuiven
        this.t0 += Math.round(this.fitB / 2);
        return;
      }
      this.fitA = p.x;
      this.acquire = false;
    }
    while (this.nextLine < m.lines) {
      const n = this.nextLine;
      const comps = m.comps;
      const lastEnd = Math.max(...comps.map((c) => c.start + c.dur), m.syncMs);
      const need = this.syncPos(n) + (lastEnd + 15) * MS;
      if (avail < need) return;
      // sync zoeken rond de verwachte plek
      const exp = this.syncPos(n);
      // in het begin ruim zoeken (de VIS-stopbit loopt bij sommige modes over in de sync)
      const win = (this.syncs.length < 4 ? m.syncMs + 12 : 8) * MS;
      const p = this.findSync(exp - win, exp + win, m);
      if (p && p.q > 0.7) {
        this.syncs.push({ n, x: p.x });
        this.missed = 0;
        this.fit(m);
      } else if (++this.missed > 25) {
        this.finish(n > m.lines * 0.3);
        return;
      }
      this.renderLine(n, tr);
      this.nextLine++;
      this.status.line = this.nextLine;
      // af en toe alles opnieuw tekenen met de nieuwste scheefheid
      if (this.nextLine % 16 === 0) this.renderAll();
      this.onUpdate();
    }
    if (this.nextLine >= m.lines) this.finish(true);
  }

  private findSync(from: number, to: number, m: SstvMode): { x: number; q: number } | null {
    const tr = this.track!;
    const len = Math.round(m.syncMs * MS);
    let best = -1;
    let bestQ = -1;
    const a = Math.max(0, Math.floor(from));
    const b = Math.min(tr.length - len - 1, Math.ceil(to));
    if (b <= a) return null;
    // lopende som: aantal monsters onder 1350 Hz in [x, x+len)
    let cnt = 0;
    for (let i = a; i < a + len; i++) if (tr[i] < 1350) cnt++;
    for (let x = a; x <= b; x++) {
      // voor de rand: het monster net vóór de sync hoort niet laag te zijn
      const pre = x > 2 && tr[x - 2] < 1350 ? 0.15 : 0;
      const q = cnt / len - pre;
      if (q > bestQ) {
        bestQ = q;
        best = x;
      }
      if (tr[x] < 1350) cnt--;
      if (tr[x + len] < 1350) cnt++;
    }
    return best < 0 ? null : { x: best, q: bestQ };
  }

  private fit(m: SstvMode) {
    const s = this.syncs;
    if (s.length < 4) {
      // nog weinig: alleen de verschuiving bijstellen
      const last = s[s.length - 1];
      this.fitA = last.x - this.fitB * last.n;
      return;
    }
    let pts = s;
    for (let iter = 0; iter < 2; iter++) {
      let sn = 0, sx = 0, snn = 0, snx = 0;
      for (const p of pts) {
        sn += p.n;
        sx += p.x;
        snn += p.n * p.n;
        snx += p.n * p.x;
      }
      const k = pts.length;
      const den = k * snn - sn * sn;
      if (den <= 0) return;
      const b = (k * snx - sn * sx) / den;
      const a = (sx - b * sn) / k;
      // scheefheid begrenzen (±2%)
      const nominal = m.lineMs * MS;
      if (Math.abs(b / nominal - 1) > 0.02) return;
      this.fitA = a;
      this.fitB = b;
      pts = s.filter((p) => Math.abs(p.x - (a + b * p.n)) < 2 * MS);
      if (pts.length < 4) break;
    }
    this.status.slantPpm = Math.round((this.fitB / (m.lineMs * MS) - 1) * 1e6);
  }

  private renderAll() {
    for (let n = 0; n < this.nextLine; n++) this.renderLine(n, this.track!);
  }

  /** Gemiddelde frequentie → waarde 0…255 over [t, t+d) (monsters). */
  private val(t: number, d: number) {
    const tr = this.track!;
    const a = Math.max(0, Math.floor(t));
    const b = Math.min(tr.length, Math.max(a + 1, Math.ceil(t + d)));
    let s = 0;
    for (let i = a; i < b; i++) s += tr[i];
    const f = s / (b - a);
    return clamp255(((f - 1500) / 800) * 255);
  }

  private renderLine(n: number, _tr: Float32Array, partner = true) {
    const m = this.status.mode!;
    const img = this.image!.data;
    const W = m.width;
    const scale = this.fitB / (m.lineMs * MS); // scheefheid ook binnen de lijn
    const comp = (ch: Ch, x: number, line = n) => {
      const c = m.comps.find((k) => k.ch === ch)!;
      const d = (c.dur / W) * MS * scale;
      return this.val(this.syncPos(line) + c.start * MS * scale + d * x, d);
    };
    const put = (y: number, x: number, r: number, g: number, b: number) => {
      if (y >= m.height) return;
      const i = (y * W + x) * 4;
      img[i] = r;
      img[i + 1] = g;
      img[i + 2] = b;
    };
    const rgbOf = (Y: number, ry: number, by: number) => {
      const cr = ry - 128;
      const cb = by - 128;
      return [clamp255(Y + 1.402 * cr), clamp255(Y - 0.344136 * cb - 0.714136 * cr), clamp255(Y + 1.772 * cb)] as const;
    };
    // Robot 36: even lijnen dragen R-Y, oneven B-Y; de partnerlijn alleen als die er al is
    const odd = n % 2 === 1;
    const pair = odd ? n - 1 : n + 1;
    const pairReady = pair >= 0 && pair < m.lines && (pair < n || pair < this.nextLine);
    for (let x = 0; x < W; x++) {
      switch (m.color) {
        case "rgb":
          put(n, x, comp("R", x), comp("G", x), comp("B", x));
          break;
        case "ycc": {
          const [r, g, b] = rgbOf(comp("Y", x), comp("RY", x), comp("BY", x));
          put(n, x, r, g, b);
          break;
        }
        case "pd": {
          const ry = comp("RY", x);
          const by = comp("BY", x);
          const a = rgbOf(comp("Y0", x), ry, by);
          const b2 = rgbOf(comp("Y1", x), ry, by);
          put(2 * n, x, a[0], a[1], a[2]);
          put(2 * n + 1, x, b2[0], b2[1], b2[2]);
          break;
        }
        case "robot36": {
          const own = comp("C", x);
          const other = pairReady ? comp("C", x, pair) : 128;
          const [r, g, b] = rgbOf(comp("Y", x), odd ? other : own, odd ? own : other);
          put(n, x, r, g, b);
          break;
        }
      }
    }
    // bij een oneven Robot 36-lijn ook de even lijn ervoor bijwerken (nu met B-Y)
    if (m.color === "robot36" && odd && partner) this.renderLine(n - 1, _tr, false);
  }

  private finish(complete: boolean) {
    const m = this.status.mode;
    if (!m || !this.image) return this.reset();
    this.renderAll();
    const img = this.image;
    this.reset();
    this.onDone(img, m, complete);
  }
}

/** Test: beeld → audio (met ruis, frequentiefout en klokverschil) → beeld. Geeft de gemiddelde fout per kanaal (0…255). */
export function sstvLoopback(id: SstvModeId, noise = 0, clockPpm = 0): { err: number; mode: string | null; slant: number } {
  const m = sstvMode(id);
  const img = new Uint8ClampedArray(m.width * m.height * 4);
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++) {
      const i = (y * m.width + x) * 4;
      img[i] = (x * 255) / m.width;
      img[i + 1] = (y * 255) / m.height;
      img[i + 2] = ((x + y) % 64) * 4;
      img[i + 3] = 255;
    }
  let audio = sstvEncode(m, img);
  if (clockPpm) {
    const r = 1 + clockPpm / 1e6;
    const n = Math.floor(audio.length / r);
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i * r;
      const k = Math.floor(t);
      const f = t - k;
      b[i] = audio[k] * (1 - f) + (audio[k + 1] ?? 0) * f;
    }
    audio = b;
  }
  const pad = new Float32Array(48000 + audio.length + 48000);
  pad.set(audio, 24000);
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  if (noise > 0)
    for (let i = 0; i < pad.length; i++) {
      const u = rnd() || 1e-9;
      pad[i] += noise * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    }
  const d = new SstvDecoder();
  let got: ImageData | null = null;
  let mode: string | null = null;
  d.onStart = (mm) => (mode = mm.id);
  d.onDone = (im) => (got = im);
  for (let i = 0; i < pad.length; i += 960) d.process(pad.subarray(i, i + 960));
  const g = got as ImageData | null;
  if (!g) return { err: 255, mode, slant: d.status.slantPpm };
  let e = 0;
  let cnt = 0;
  for (let y = 4; y < m.height - 4; y++)
    for (let x = 8; x < m.width - 8; x++) {
      const i = (y * m.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        e += Math.abs(g.data[i + c] - img[i + c]);
        cnt++;
      }
    }
  return { err: e / cnt, mode, slant: 0 };
}

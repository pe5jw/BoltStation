// Signaalanalyse van de ontvangen audio (USB/LSB/AM/FM): spectrum, ruisvloer, SNR,
// herkenning van wat er in de doorlaatband zit, SSB-afstemhulp en de bandbreedte van
// het tegenstation. Alles op audio-frequenties (Hz boven de draaggolf/LO).

import { fftInPlace } from "./afc";
import { Signal } from "./client";

/** Breedband-analyse loopt (DIGU 10 kHz): het tabblad Analyse blijft dan open, ook al staat de mode op DIGU. */
export const wideAnalysis = new Signal<boolean>(false);

/** Interne samplerate na decimatie: genoeg voor eSSB tot 6 kHz. */
const TARGET_RATE = 12_000;
/** FFT-lengte (bij 12 kHz: 171 ms, 5,9 Hz per bin). */
export const AN_N = 2048;
const HOP = AN_N / 2;
/** Aantal frames in de geschiedenis voor de herkenning (≈ 4 s). */
const HIST = 48;
/** Tijdsignaal voor PSK- en RTTY-metingen (≈ 2 s). */
const TIME_LEN = 24_576;

export type SignalKind = "carrier" | "cw" | "rtty" | "psk31" | "psk63" | "ft8" | "ft4" | "voice" | "am";

export interface Component {
  kind: SignalKind;
  /** audiofrequentie van het midden (Hz) */
  hz: number;
  /** breedte (Hz) */
  widthHz: number;
  /** sterkte boven de ruis (dB) */
  snrDb: number;
  /** RTTY: shift en baudrate */
  shiftHz?: number;
  baud?: number;
  /** spraak: bereik */
  lowHz?: number;
  highHz?: number;
}

export interface TuneHint {
  /** hoeveel Hz het signaal in de audio te hoog zit (negatief = te laag) */
  offsetHz: number;
  /** 0…1 */
  confidence: number;
  /** aantal stemhebbende frames dat meetelt */
  frames: number;
}

export interface Bandwidth {
  lowHz: number;
  highHz: number;
  /** de bovenkant valt samen met je eigen filter: het signaal kan breder zijn */
  limitedByFilter: boolean;
}

export interface AnalyseFrame {
  rate: number;
  binHz: number;
  /** gemiddeld spectrum (dB) */
  spec: Float32Array;
  /** piekwaarde (dB, zakt langzaam) */
  peak: Float32Array;
  /** het laatste losse frame (dB), voor de waterval */
  raw: Float32Array;
  noiseDb: number;
  /** signaal-ruisverhouding in de doorlaatband (dB) */
  snrDb: number;
  /** audioniveau (dBFS) */
  levelDb: number;
  peakDb: number;
  clipping: boolean;
}

export interface AnalyseResult {
  components: Component[];
  tune: TuneHint | null;
  bandwidth: Bandwidth | null;
}

const db = (p: number) => 10 * Math.log10(p + 1e-20);

/** Laagdoorlaat-FIR voor de decimatie (windowed sinc, Blackman). */
function lowpass(taps: number, cutoff: number): Float32Array {
  const h = new Float32Array(taps);
  const m = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - m;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}

/** Percentiel van een deel van een array. */
function percentile(a: Float32Array, from: number, to: number, q: number): number {
  const v = Array.from(a.subarray(Math.max(0, from), Math.max(from + 1, to))).sort((x, y) => x - y);
  return v[Math.min(v.length - 1, Math.max(0, Math.floor(q * v.length)))];
}

/**
 * Binbereik binnen het ontvangstfilter (met een kleine marge van de flanken af).
 * Buiten het filter is de audio vrijwel stil; dat mag niet als ruisvloer tellen.
 */
function passBins(filter: [number, number], binHz: number, rate: number, B: number): [number, number] {
  const top = Math.min(11_000, rate / 2 - 100, filter[1] > 0 ? filter[1] : 3000);
  const bot = Math.max(80, filter[0]);
  const margin = Math.min(100, (top - bot) * 0.06);
  let k0 = Math.max(2, Math.ceil((bot + margin) / binHz));
  let k1 = Math.min(B - 2, Math.floor((top - margin) / binHz));
  if (k1 - k0 < 8) {
    // heel smal filter (CW): dan het hele filter zonder marge
    k0 = Math.max(2, Math.floor(bot / binHz));
    k1 = Math.min(B - 2, Math.max(k0 + 4, Math.ceil(top / binHz)));
  }
  return [k0, k1];
}

/**
 * Ruisvloer (dB per bin) binnen [k0, k1]: per bin het 20e percentiel over de tijd
 * (de stille momenten tussen woorden en tekens), gecorrigeerd naar het gemiddelde
 * van ruis (+6,5 dB), daarna de mediaan over de bins.
 */
function noiseFromHist(hist: Float32Array[], k0: number, k1: number): number {
  const T = hist.length;
  const q = Math.floor(T * 0.2);
  const col = new Float32Array(T);
  const per: number[] = [];
  for (let k = k0; k <= k1; k++) {
    for (let t = 0; t < T; t++) col[t] = hist[t][k];
    col.sort();
    per.push(col[q]);
  }
  per.sort((a, b) => a - b);
  const med = per[Math.floor(per.length / 2)] ?? 0;
  return db(med) + 6.5;
}

export class AudioAnalyser {
  rate = TARGET_RATE;
  private target = TARGET_RATE;
  private inRate = 0;
  private decim = 1;
  private fir: Float32Array = new Float32Array([1]);
  private firBuf: Float32Array = new Float32Array(1);
  private firPos = 0;
  private phase = 0;

  private frame = new Float32Array(AN_N);
  private fill = 0;
  private win = new Float32Array(AN_N);
  private re = new Float32Array(AN_N);
  private im = new Float32Array(AN_N);

  readonly bins = AN_N / 2;
  private avg = new Float32Array(AN_N / 2);
  private peak = new Float32Array(AN_N / 2).fill(-200);
  private hist: Float32Array[] = [];
  /** tijdsignaal na decimatie, ringbuffer */
  private time = new Float32Array(TIME_LEN);
  private timePos = 0;
  private timeFill = 0;

  private lvlSum = 0;
  private lvlN = 0;
  private lvlPk = 0;
  private framesSinceAnalyse = 0;

  readonly tuner = new SsbTuner();
  readonly bw = new BandwidthMeter();

  /** filter in audio-Hz: [laag, hoog] (positief) */
  filter: [number, number] = [150, 2850];

  onFrame: ((f: AnalyseFrame) => void) | null = null;
  onResult: ((r: AnalyseResult) => void) | null = null;

  constructor() {
    for (let i = 0; i < AN_N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / AN_N);
  }

  get binHz() {
    return this.rate / AN_N;
  }

  reset() {
    this.avg.fill(0);
    this.peak.fill(-200);
    this.hist = [];
    this.fill = 0;
    this.timeFill = 0;
    this.tuner.reset();
    this.bw.reset();
  }

  /** Breedband: analyse op 24 kHz (tot ≈ 11 kHz audio) in plaats van 12 kHz. */
  setWide(on: boolean) {
    const t = on ? 2 * TARGET_RATE : TARGET_RATE;
    if (t === this.target) return;
    this.target = t;
    this.inRate = 0; // bij het volgende blok opnieuw instellen
  }

  get wide() {
    return this.target > TARGET_RATE;
  }

  private setRate(r: number) {
    this.inRate = r;
    this.decim = Math.max(1, Math.round(r / this.target));
    this.rate = r / this.decim;
    const taps = this.decim > 1 ? 16 * this.decim + 1 : 1;
    this.fir = this.decim > 1 ? lowpass(taps, 0.45 / this.decim) : new Float32Array([1]);
    this.firBuf = new Float32Array(taps);
    this.firPos = 0;
    this.phase = 0;
    this.reset();
  }

  push(samples: Float32Array, rate: number) {
    if (rate !== this.inRate) this.setRate(rate);
    const fir = this.fir;
    const n = fir.length;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      const ax = Math.abs(x);
      if (ax > this.lvlPk) this.lvlPk = ax;
      this.lvlSum += x * x;
      this.lvlN++;
      let y = x;
      if (this.decim > 1) {
        this.firBuf[this.firPos] = x;
        this.firPos = (this.firPos + 1) % n;
        if (++this.phase < this.decim) continue;
        this.phase = 0;
        y = 0;
        let k = this.firPos;
        for (let j = 0; j < n; j++) {
          y += fir[j] * this.firBuf[k];
          if (++k === n) k = 0;
        }
      }
      this.time[this.timePos] = y;
      this.timePos = (this.timePos + 1) % TIME_LEN;
      if (this.timeFill < TIME_LEN) this.timeFill++;
      this.frame[this.fill++] = y;
      if (this.fill === AN_N) {
        this.process();
        this.frame.copyWithin(0, HOP);
        this.fill = AN_N - HOP;
      }
    }
  }

  /** De laatste `n` samples van het tijdsignaal (oudste eerst). */
  recent(n: number): Float32Array {
    n = Math.min(n, this.timeFill);
    const out = new Float32Array(n);
    let k = (this.timePos - n + TIME_LEN) % TIME_LEN;
    for (let i = 0; i < n; i++) {
      out[i] = this.time[k];
      if (++k === TIME_LEN) k = 0;
    }
    return out;
  }

  private process() {
    const { re, im, win, frame } = this;
    for (let i = 0; i < AN_N; i++) {
      re[i] = frame[i] * win[i];
      im[i] = 0;
    }
    fftInPlace(re, im);
    const B = this.bins;
    const p = new Float32Array(B);
    const raw = new Float32Array(B);
    const norm = 4 / (AN_N * AN_N); // Hann: amplitude 1 → ±0 dB
    for (let k = 0; k < B; k++) {
      p[k] = (re[k] * re[k] + im[k] * im[k]) * norm;
      raw[k] = db(p[k]);
    }
    const first = this.hist.length === 0;
    for (let k = 0; k < B; k++) {
      this.avg[k] = first ? p[k] : this.avg[k] * 0.7 + p[k] * 0.3;
      this.peak[k] = Math.max(this.peak[k] - 0.4, raw[k]);
    }
    this.hist.push(p);
    if (this.hist.length > HIST) this.hist.shift();

    const binHz = this.binHz;
    const kMax = Math.min(B - 1, Math.floor(Math.min(11_000, this.rate / 2 - 100) / binHz));
    const spec = new Float32Array(B);
    for (let k = 0; k < B; k++) spec[k] = db(this.avg[k]);
    const [pk0, pk1] = passBins(this.filter, binHz, this.rate, B);
    void kMax;
    // met weinig geschiedenis nog even het gemiddelde spectrum gebruiken
    const noiseDb = this.hist.length >= 12 ? noiseFromHist(this.hist, pk0, pk1) : percentile(spec, pk0, pk1, 0.2);
    // SNR in de doorlaatband: totale signaalenergie t.o.v. de ruis in dezelfde breedte
    const fLo = Math.max(1, Math.floor(this.filter[0] / binHz));
    const fHi = Math.min(kMax, Math.ceil(this.filter[1] / binHz));
    let tot = 0;
    for (let k = fLo; k <= fHi; k++) tot += this.avg[k];
    const nLin = Math.pow(10, noiseDb / 10) * (fHi - fLo + 1);
    const snrDb = tot > nLin ? db(tot - nLin) - db(nLin) : -30;

    const levelDb = db(this.lvlSum / Math.max(1, this.lvlN));
    const peakDb = 20 * Math.log10(this.lvlPk + 1e-9);
    const clipping = this.lvlPk >= 0.99;
    this.lvlSum = 0;
    this.lvlN = 0;
    this.lvlPk = 0;

    this.tuner.frame(raw, binHz, noiseDb, this.filter);
    this.bw.frame(p, binHz, noiseDb, this.filter);

    this.onFrame?.({ rate: this.rate, binHz, spec, peak: this.peak, raw, noiseDb, snrDb, levelDb, peakDb, clipping });

    if (++this.framesSinceAnalyse >= 4 && this.hist.length >= 12) {
      this.framesSinceAnalyse = 0;
      this.onResult?.(this.analyse());
    }
  }

  /** Herkenning over de laatste paar seconden. */
  analyse(): AnalyseResult {
    const components = classify(this.hist, this.binHz, this.rate, (n) => this.recent(n), this.filter);
    // afstemhulp en bandbreedte alleen als er spraak is
    const voice = components.some((c) => c.kind === "voice");
    return { components, tune: voice ? this.tuner.result() : null, bandwidth: voice ? this.bw.result() : null };
  }
}

// ---------------------------------------------------------------- herkenning

interface Group {
  k0: number;
  k1: number;
  kPeak: number;
  hz: number;
  widthHz: number;
  snrDb: number;
  /** vermogen per frame (som over de groep) */
  env: Float32Array;
  /** fractie frames waarin de groep duidelijk aanwezig is */
  onFrac: number;
  transitions: number;
  /** spreiding van het vermogen als het signaal aan is (variatiecoëfficiënt) */
  cvOn: number;
  /** spreiding van de piekpositie tussen frames (Hz) */
  peakJitterHz: number;
}

function classify(
  hist: Float32Array[],
  binHz: number,
  rate: number,
  recent: (n: number) => Float32Array,
  filter: [number, number],
): Component[] {
  const B = hist[0].length;
  const T = hist.length;
  // alleen binnen het ontvangstfilter zoeken
  const [kMin, kMax] = passBins(filter, binHz, rate, B);
  // gemiddelde én maximum per bin over de geschiedenis
  const mean = new Float32Array(B);
  const max = new Float32Array(B);
  for (const p of hist)
    for (let k = 0; k < B; k++) {
      mean[k] += p[k] / T;
      if (p[k] > max[k]) max[k] = p[k];
    }
  const meanDb = mean.map((v) => db(v));
  const maxDb = max.map((v) => db(v));
  const noise = noiseFromHist(hist, kMin, kMax);

  // groepen: aaneengesloten bins die ruim boven de ruis uitkomen (gemiddeld of af en toe)
  const hot = new Uint8Array(B);
  for (let k = kMin; k <= kMax; k++) if (meanDb[k] > noise + 6 || maxDb[k] > noise + 14) hot[k] = 1;
  const groups: Group[] = [];
  for (let k = kMin; k <= kMax; k++) {
    if (!hot[k]) continue;
    let k1 = k;
    while (k1 + 1 <= kMax && (hot[k1 + 1] || (k1 + 2 <= kMax && hot[k1 + 2]))) k1++;
    groups.push(makeGroup(hist, k, k1, binHz, noise, maxDb));
    k = k1;
  }

  const out: Component[] = [];
  const used = new Set<Group>();

  // spraak: brede, sterk wisselende energie
  const voice = detectVoice(hist, binHz, noise, kMin, kMax);

  // RTTY: twee duidelijke toppen op een bekende shift, om beurten aan. Harde FSK heeft
  // brede flanken, dus hier wordt naar toppen gezocht in plaats van naar losse groepen.
  const peaks = findPeaks(meanDb, noise, kMin, kMax, binHz, hist);
  const rttySpans: [number, number][] = [];
  const usedPk = new Set<number>();
  const pairs: { a: Peak; b: Peak; shift: number; score: number }[] = [];
  for (let i = 0; i < peaks.length; i++)
    for (let j = i + 1; j < peaks.length; j++) {
      const a = peaks[i];
      const b = peaks[j];
      const shift = Math.abs(b.hz - a.hz);
      const known = [170, 200, 425, 450, 850].find((s) => Math.abs(shift - s) <= s * 0.08 + 6);
      if (!known) continue;
      if (Math.abs(a.snrDb - b.snrDb) > 12 || Math.min(a.snrDb, b.snrDb) < 12) continue;
      if (a.onFrac < 0.4 || b.onFrac < 0.4) continue;
      if (envCorr(a.env, b.env) > 0.5) continue; // beide tegelijk aan/uit: geen FSK
      pairs.push({ a, b, shift, score: a.snrDb + b.snrDb });
    }
  pairs.sort((x, y) => y.score - x.score);
  for (const { a, b, shift } of pairs) {
    if (usedPk.has(a.k) || usedPk.has(b.k)) continue;
    // toppen binnen een al gevonden RTTY-signaal zijn overgangen tussen mark en space
    if (rttySpans.some(([l, h]) => (a.hz >= l && a.hz <= h) || (b.hz >= l && b.hz <= h))) continue;
    usedPk.add(a.k);
    usedPk.add(b.k);
    const center = (a.hz + b.hz) / 2;
    const baud = estimateBaud(recent(Math.round(rate * 2)), rate, center, shift);
    rttySpans.push([Math.min(a.hz, b.hz) - 150 - 4 * baud, Math.max(a.hz, b.hz) + 150 + 4 * baud]);
    out.push({ kind: "rtty", hz: center, widthHz: shift + 2 * baud, snrDb: Math.max(a.snrDb, b.snrDb), shiftHz: Math.round(shift / 5) * 5, baud });
  }
  // flanken en zijlobben van een RTTY-signaal niet nog eens apart melden
  for (const g of groups) if (rttySpans.some(([l, h]) => g.hz >= l && g.hz <= h)) used.add(g);

  const strongest = groups.reduce((m, g) => Math.max(m, g.snrDb), 0);
  for (const g of groups) {
    if (used.has(g)) continue;
    if (g.snrDb < 8) continue;
    // zwakke toppen vlak naast een veel sterker signaal: zijlobben/sleutelklikken
    if (g.snrDb < strongest - 30 && groups.some((o) => o !== g && o.snrDb > g.snrDb + 25 && Math.abs(o.hz - g.hz) < 900)) continue;
    if (g.widthHz <= 120) {
      // PSK: omhullende met een vaste klok (31,25 of 62,5 Hz)
      if (g.widthHz >= 12 && g.onFrac > 0.6) {
        const psk = pskClock(recent(Math.round(rate * 2)), rate, g.hz);
        if (psk) {
          out.push({ kind: psk === 31 ? "psk31" : "psk63", hz: g.hz, widthHz: g.widthHz, snrDb: g.snrDb });
          used.add(g);
          continue;
        }
      }
      // FT8/FT4: constante omhullende, toon springt binnen ~50 of ~85 Hz
      if (g.widthHz >= 30 && g.onFrac > 0.5 && g.cvOn < 0.45 && g.peakJitterHz > 4) {
        out.push({ kind: g.widthHz <= 85 ? "ft8" : "ft4", hz: g.hz, widthHz: g.widthHz, snrDb: g.snrDb });
        used.add(g);
        continue;
      }
      if (g.widthHz <= 30) {
        if (g.onFrac > 0.92 && g.cvOn < 0.3 && g.transitions <= 2) out.push({ kind: "carrier", hz: g.hz, widthHz: g.widthHz, snrDb: g.snrDb });
        else if (g.transitions >= 3) out.push({ kind: "cw", hz: g.hz, widthHz: g.widthHz, snrDb: g.snrDb });
        else continue;
        used.add(g);
      }
    }
  }

  if (voice) {
    // een vaste draaggolf midden in de spraak: AM-signaal
    const car = out.find((c) => c.kind === "carrier" && c.hz > voice.lowHz + 150 && c.hz < voice.highHz - 150);
    if (car) {
      out.splice(out.indexOf(car), 1);
      for (let i = out.length - 1; i >= 0; i--) {
        const c = out[i];
        if ((c.kind === "cw" || c.kind === "ft8" || c.kind === "ft4" || c.kind === "psk31" || c.kind === "psk63") && c.hz > voice.lowHz - 100 && c.hz < voice.highHz + 250) out.splice(i, 1);
      }
      out.push({ kind: "am", hz: car.hz, widthHz: voice.highHz - voice.lowHz, snrDb: car.snrDb, lowHz: voice.lowHz, highHz: voice.highHz });
    } else {
      // smalle dingen in het spraakbereik zijn meestal boventonen van de stem
      for (let i = out.length - 1; i >= 0; i--) {
        const c = out[i];
        if (c.kind !== "rtty" && c.kind !== "carrier" && c.hz > voice.lowHz - 100 && c.hz < voice.highHz + 250 && c.snrDb < voice.snrDb + 3) out.splice(i, 1);
      }
      out.push({ kind: "voice", hz: (voice.lowHz + voice.highHz) / 2, widthHz: voice.highHz - voice.lowHz, snrDb: voice.snrDb, lowHz: voice.lowHz, highHz: voice.highHz });
    }
  }
  return out.sort((a, b) => b.snrDb - a.snrDb).slice(0, 8);
}

function makeGroup(hist: Float32Array[], k0: number, k1: number, binHz: number, noise: number, maxDb: Float32Array): Group {
  const T = hist.length;
  let kPeak = k0;
  for (let k = k0; k <= k1; k++) if (maxDb[k] > maxDb[kPeak]) kPeak = k;
  // breedte: bins binnen 15 dB van de piek (op basis van het maximum, zodat springende tonen meetellen)
  let a = kPeak;
  let b = kPeak;
  while (a > k0 && maxDb[a - 1] > maxDb[kPeak] - 15) a--;
  while (b < k1 && maxDb[b + 1] > maxDb[kPeak] - 15) b++;
  // midden: vermogensgewogen
  let sw = 0;
  let s = 0;
  const env = new Float32Array(T);
  const peaks: number[] = [];
  for (let t = 0; t < T; t++) {
    const p = hist[t];
    let e = 0;
    let best = a;
    for (let k = a; k <= b; k++) {
      e += p[k];
      s += p[k] * k;
      sw += p[k];
      if (p[k] > p[best]) best = k;
    }
    env[t] = e;
    peaks.push(best);
  }
  const kc = sw > 0 ? s / sw : kPeak;
  const eMax = Math.max(...env);
  const thr = eMax * 0.12; // ≈ −9 dB
  let on = 0;
  let trans = 0;
  let prev = env[0] > thr;
  let sumOn = 0;
  let sumOn2 = 0;
  const onPeaks: number[] = [];
  for (let t = 0; t < T; t++) {
    const isOn = env[t] > thr;
    if (isOn) {
      on++;
      sumOn += env[t];
      sumOn2 += env[t] * env[t];
      onPeaks.push(peaks[t]);
    }
    if (isOn !== prev) trans++;
    prev = isOn;
  }
  const mOn = on ? sumOn / on : 0;
  const cvOn = on && mOn > 0 ? Math.sqrt(Math.max(0, sumOn2 / on - mOn * mOn)) / mOn : 1;
  const mp = onPeaks.reduce((x, y) => x + y, 0) / Math.max(1, onPeaks.length);
  const jitter = Math.sqrt(onPeaks.reduce((x, y) => x + (y - mp) * (y - mp), 0) / Math.max(1, onPeaks.length)) * binHz;
  return {
    k0: a,
    k1: b,
    kPeak,
    hz: kc * binHz,
    widthHz: (b - a + 1) * binHz,
    snrDb: maxDb[kPeak] - noise,
    env,
    onFrac: on / T,
    transitions: trans,
    cvOn,
    peakJitterHz: jitter,
  };
}

interface Peak {
  k: number;
  hz: number;
  snrDb: number;
  env: Float32Array;
  onFrac: number;
}

/** Duidelijke toppen in het gemiddelde spectrum (de hoogste binnen ±40 Hz, ≥ 6 dB prominent). */
function findPeaks(meanDb: Float32Array, noise: number, kMin: number, kMax: number, binHz: number, hist: Float32Array[]): Peak[] {
  const w = Math.max(2, Math.round(40 / binHz));
  const wp = Math.max(3, Math.round(70 / binHz));
  const out: Peak[] = [];
  for (let k = kMin + 1; k < kMax; k++) {
    const v = meanDb[k];
    if (v < noise + 12) continue;
    let top = true;
    for (let j = Math.max(kMin, k - w); j <= Math.min(kMax, k + w) && top; j++) if (meanDb[j] > v) top = false;
    if (!top) continue;
    let lo = v;
    for (let j = Math.max(kMin, k - wp); j <= Math.min(kMax, k + wp); j++) lo = Math.min(lo, meanDb[j]);
    if (v - lo < 6) continue;
    // fijne positie: parabool
    const a = meanDb[k - 1];
    const c = meanDb[k + 1];
    const den = a - 2 * v + c;
    const off = den < 0 ? (0.5 * (a - c)) / den : 0;
    const T = hist.length;
    const env = new Float32Array(T);
    for (let t = 0; t < T; t++) env[t] = hist[t][k - 1] + hist[t][k] + hist[t][k + 1];
    const mx = Math.max(...env);
    let on = 0;
    for (const e of env) if (e > mx * 0.12) on++;
    out.push({ k, hz: (k + off) * binHz, snrDb: v - noise, env, onFrac: on / T });
  }
  return out;
}

function envCorr(a: Float32Array, b: Float32Array): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i] / n;
    mb += b[i] / n;
  }
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 1;
}

/** Spraak: energie over een breed stuk (≥ 500 Hz) dat sterk in de tijd wisselt. */
function detectVoice(hist: Float32Array[], binHz: number, noise: number, kMin: number, kMax: number) {
  const T = hist.length;
  const k300 = Math.max(kMin, Math.floor(250 / binHz));
  const k3k = Math.min(kMax, Math.ceil(3200 / binHz));
  // per frame: aantal bins boven de ruis in het spraakbereik
  const nLin = Math.pow(10, (noise + 8) / 10);
  const band = new Float32Array(T);
  let activeFrames = 0;
  const count = new Float32Array(kMax + 1);
  for (let t = 0; t < T; t++) {
    const p = hist[t];
    let n = 0;
    let e = 0;
    for (let k = k300; k <= k3k; k++) {
      e += p[k];
      if (p[k] > nLin) n++;
    }
    band[t] = e;
    if (n * binHz > 250) {
      activeFrames++;
      for (let k = kMin; k <= kMax; k++) if (p[k] > nLin) count[k]++;
    }
  }
  if (activeFrames < 4) return null;
  void band;
  // spraak wisselt sterk: het aantal actieve bins per frame varieert (een vaste draaggolf telt niet mee)
  const counts: number[] = [];
  for (let t = 0; t < T; t++) {
    let n = 0;
    for (let k = k300; k <= k3k; k++) if (hist[t][k] > nLin) n++;
    counts.push(n);
  }
  const cm = counts.reduce((a, b) => a + b, 0) / T;
  const cv = cm > 0 ? Math.sqrt(counts.reduce((a, b) => a + (b - cm) ** 2, 0) / T) / cm : 0;
  if (cv < 0.3) return null;
  // de wisselende energie moet over een breed stuk verdeeld zijn (niet één CW-toon met klikken)
  const vr = new Float32Array(kMax + 1);
  for (let k = k300; k <= k3k; k++) {
    let m1 = 0;
    for (let t = 0; t < T; t++) m1 += hist[t][k] / T;
    let v = 0;
    for (let t = 0; t < T; t++) v += (hist[t][k] - m1) ** 2 / T;
    vr[k] = Math.sqrt(v);
  }
  let kv = k300;
  let tot = 0;
  for (let k = k300; k <= k3k; k++) {
    tot += vr[k];
    if (vr[k] > vr[kv]) kv = k;
  }
  const hw = Math.max(2, Math.round(20 / binHz));
  let near = 0;
  for (let k = kv - hw; k <= kv + hw; k++) if (k >= k300 && k <= k3k) near += vr[k];
  if (tot <= 0 || near / tot > 0.35) return null;
  // bereik: bins die in ≥ 20 % van de actieve frames boven de ruis komen
  let lo = -1;
  let hi = -1;
  for (let k = kMin; k <= kMax; k++)
    if (count[k] >= activeFrames * 0.2) {
      if (lo < 0) lo = k;
      hi = k;
    }
  if (lo < 0 || (hi - lo) * binHz < 500) return null;
  let pk = 0;
  for (let t = 0; t < T; t++) for (let k = lo; k <= hi; k++) pk = Math.max(pk, hist[t][k]);
  return { lowHz: lo * binHz, highHz: (hi + 1) * binHz, snrDb: db(pk) - noise };
}

/** Complex mengen naar 0 Hz en middelen over `box` samples; geeft het basisbandsignaal terug. */
function mixDown(x: Float32Array, rate: number, hz: number, box: number): { re: Float32Array; im: Float32Array } {
  const n = x.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const w = (2 * Math.PI * hz) / rate;
  let sr = 0;
  let si = 0;
  const br = new Float32Array(box);
  const bi = new Float32Array(box);
  for (let i = 0; i < n; i++) {
    const r = x[i] * Math.cos(w * i);
    const q = -x[i] * Math.sin(w * i);
    const j = i % box;
    sr += r - br[j];
    si += q - bi[j];
    br[j] = r;
    bi[j] = q;
    re[i] = sr / box;
    im[i] = si / box;
  }
  return { re, im };
}

/** PSK31/PSK63: de omhullende dipt op de symboolklok. Geeft 31, 63 of null. */
function pskClock(x: Float32Array, rate: number, hz: number): 31 | 63 | null {
  if (x.length < rate) return null;
  const box = Math.max(4, Math.round(rate / 250)); // ≈ 4 ms
  const { re, im } = mixDown(x, rate, hz, box);
  // omhullende op 500 Hz
  const step = Math.max(1, Math.round(rate / 500));
  const fs = rate / step;
  const env: number[] = [];
  for (let i = box; i < x.length; i += step) env.push(Math.hypot(re[i], im[i]));
  const m = env.reduce((a, b) => a + b, 0) / env.length;
  if (m <= 0) return null;
  // PSK: de omhullende zakt bij elke fasesprong (bijna) naar nul; FSK (FT8) blijft vlak
  const sorted = [...env].sort((a, b) => a - b);
  if (sorted[Math.floor(sorted.length * 0.05)] > sorted[Math.floor(sorted.length / 2)] * 0.45) return null;
  const e = env.map((v) => v - m);
  const pw = (f: number) => {
    let r = 0;
    let q = 0;
    for (let i = 0; i < e.length; i++) {
      r += e[i] * Math.cos((2 * Math.PI * f * i) / fs);
      q += e[i] * Math.sin((2 * Math.PI * f * i) / fs);
    }
    return r * r + q * q;
  };
  // referentie: gemiddelde over 10…150 Hz, buiten de klokfrequenties
  let ref = 0;
  let nr = 0;
  for (let f = 10; f <= 150; f += 2.5) {
    if (Math.abs(f - 31.25) < 4 || Math.abs(f - 62.5) < 4 || Math.abs(f - 93.75) < 4 || Math.abs(f - 125) < 4) continue;
    ref += pw(f);
    nr++;
  }
  ref /= Math.max(1, nr);
  const p31 = pw(31.25);
  const p63 = pw(62.5);
  if (p31 > ref * 8 && p31 * 2 > p63) return 31;
  if (p63 > ref * 8) return 63;
  return null;
}

/** RTTY-baudrate uit de lengtes van de mark/space-stukken. */
function estimateBaud(x: Float32Array, rate: number, center: number, shift: number): number {
  const box = Math.max(4, Math.round(rate / (shift * 1.2)));
  const { re, im } = mixDown(x, rate, center, box);
  // frequentieteken via de fasedraaiing, licht gladgestreken
  const runs: number[] = [];
  let sign = 0;
  let len = 0;
  let acc = 0;
  const smooth = Math.max(1, Math.round(rate / 1000));
  for (let i = 1; i < re.length; i++) {
    const d = re[i] * im[i - 1] - im[i] * re[i - 1];
    acc += d;
    if (i % smooth) continue;
    const s = acc > 0 ? 1 : -1;
    acc = 0;
    if (s === sign) len += smooth;
    else {
      if (sign !== 0) runs.push((len / rate) * 1000);
      sign = s;
      len = smooth;
    }
  }
  const cands = [45.45, 50, 75, 100];
  let best = 45.45;
  let bestErr = Infinity;
  const usable = runs.filter((r) => r >= 7 && r <= 160);
  if (usable.length < 8) return 45.45;
  for (const b of cands) {
    const unit = 1000 / b;
    let err = 0;
    for (const r of usable) {
      const k = Math.max(1, Math.round(r / unit));
      err += Math.abs(r / unit - k) / k + (r < unit * 0.7 ? 1 : 0);
    }
    err /= usable.length;
    // korte stukken mogen niet veel korter zijn dan één bit
    if (err < bestErr) {
      bestErr = err;
      best = b;
    }
  }
  return best;
}

// ---------------------------------------------------------------- SSB-afstemhulp

/**
 * Schat hoeveel Hz een SSB-stem naast de juiste afstemming zit. Stemhebbende spraak
 * heeft boventonen op k·f0; is de afstemming Δ Hz verkeerd, dan liggen ze op k·f0 + Δ.
 * Per frame wordt Δ gezocht dat het best past bij een kam van boventonen. Dat is per
 * frame alleen zeker op een veelvoud van f0 na; doordat f0 van de stem steeds verandert
 * en Δ niet, blijft over meerdere frames alleen de echte Δ over.
 */
export class SsbTuner {
  static readonly D_MIN = -400;
  static readonly D_MAX = 400;
  static readonly D_STEP = 5;
  private acc = new Float32Array((SsbTuner.D_MAX - SsbTuner.D_MIN) / SsbTuner.D_STEP + 1);
  private voiced = 0;
  private sinceVoiced = 0;

  reset() {
    this.acc.fill(0);
    this.voiced = 0;
    this.sinceVoiced = 0;
  }

  frame(rawDb: Float32Array, binHz: number, noiseDb: number, filter: [number, number]) {
    const B = rawDb.length;
    const fLo = Math.max(120, filter[0]);
    const fHi = Math.min(2400, filter[1], (B - 2) * binHz);
    const kLo = Math.floor(fLo / binHz);
    const kHi = Math.ceil(fHi / binHz);
    // stemhebbend? genoeg energie ruim boven de ruis en duidelijke toppen
    let above = 0;
    for (let k = kLo; k <= kHi; k++) if (rawDb[k] > noiseDb + 15) above++;
    if (above * binHz < 150) {
      if (++this.sinceVoiced > 140) this.reset(); // ≈ 12 s geen spraak: opnieuw beginnen
      return;
    }
    this.sinceVoiced = 0;
    // toppen benadrukken: verschil met het lokale gemiddelde (≈ 70 Hz), negatief = 0
    const half = Math.max(2, Math.round(35 / binHz));
    const lp = new Float32Array(B);
    for (let k = kLo - half; k <= kHi + half; k++) {
      if (k < 0 || k >= B) continue;
      let s = 0;
      let n = 0;
      for (let j = k - half; j <= k + half; j++)
        if (j >= 0 && j < B) {
          s += rawDb[j];
          n++;
        }
      lp[k] = Math.max(0, rawDb[k] - s / n);
    }
    const at = (hz: number) => {
      const x = hz / binHz;
      const i = Math.floor(x);
      if (i < 0 || i + 1 >= B) return 0;
      const f = x - i;
      return lp[i] * (1 - f) + lp[i + 1] * f;
    };
    const D = this.acc.length;
    const score = new Float32Array(D);
    for (let di = 0; di < D; di++) {
      const d = SsbTuner.D_MIN + di * SsbTuner.D_STEP;
      let best = 0;
      for (let f0 = 85; f0 <= 300; f0 += 2) {
        let s = 0;
        let n = 0;
        for (let k = 1; ; k++) {
          const hz = k * f0 + d;
          if (hz > fHi) break;
          if (hz < fLo) continue;
          s += at(hz);
          n++;
        }
        if (n >= 4) {
          const v = s / n;
          if (v > best) best = v;
        }
      }
      score[di] = best;
    }
    // normaliseren per frame, zodat elk stemhebbend frame even zwaar telt
    let m = 0;
    for (const v of score) m += v / D;
    let sd = 0;
    for (const v of score) sd += (v - m) ** 2 / D;
    sd = Math.sqrt(sd) || 1;
    for (let di = 0; di < D; di++) this.acc[di] = this.acc[di] * 0.985 + (score[di] - m) / sd;
    this.voiced++;
  }

  result(): TuneHint | null {
    if (this.voiced < 12) return null;
    const D = this.acc.length;
    let bi = 0;
    for (let i = 1; i < D; i++) if (this.acc[i] > this.acc[bi]) bi = i;
    const best = this.acc[bi];
    if (best <= 0) return null;
    // tweede top buiten ±40 Hz
    let second = -Infinity;
    for (let i = 0; i < D; i++) if (Math.abs(i - bi) * SsbTuner.D_STEP > 40 && this.acc[i] > second) second = this.acc[i];
    const confidence = Math.max(0, Math.min(1, (best - Math.max(0, second)) / best)) * Math.min(1, this.voiced / 40);
    // fijner: parabool door de top
    let off = SsbTuner.D_MIN + bi * SsbTuner.D_STEP;
    if (bi > 0 && bi < D - 1) {
      const a = this.acc[bi - 1];
      const c = this.acc[bi + 1];
      const den = a - 2 * best + c;
      if (den < 0) off += (0.5 * (a - c) * SsbTuner.D_STEP) / den;
    }
    return { offsetHz: Math.round(off), confidence, frames: this.voiced };
  }
}

// ---------------------------------------------------------------- bandbreedte

/** Langetermijnspectrum van alleen de frames met signaal; daaruit de onder- en bovenkant. */
export class BandwidthMeter {
  private sum: Float32Array | null = null;
  private n = 0;
  private filter: [number, number] = [0, 3000];
  private binHz = 1;
  private noiseDb = -100;

  reset() {
    this.sum = null;
    this.n = 0;
  }

  frame(p: Float32Array, binHz: number, noiseDb: number, filter: [number, number]) {
    this.binHz = binHz;
    this.filter = filter;
    this.noiseDb = this.n ? this.noiseDb * 0.95 + noiseDb * 0.05 : noiseDb;
    const B = p.length;
    const kLo = Math.floor(300 / binHz);
    const kHi = Math.ceil(2500 / binHz);
    const thr = Math.pow(10, (noiseDb + 12) / 10);
    let n = 0;
    for (let k = kLo; k <= kHi; k++) if (p[k] > thr) n++;
    if (n * binHz < 200) return; // geen (spraak)signaal
    if (!this.sum || this.sum.length !== B) {
      this.sum = new Float32Array(B);
      this.n = 0;
    }
    const a = this.n < 50 ? 1 / (this.n + 1) : 0.02;
    for (let k = 0; k < B; k++) this.sum[k] = this.sum[k] * (1 - a) + p[k] * a;
    this.n++;
  }

  result(): Bandwidth | null {
    if (!this.sum || this.n < 25) return null;
    const B = this.sum.length;
    const binHz = this.binHz;
    // gladstrijken over ≈ 60 Hz
    const half = Math.max(1, Math.round(30 / binHz));
    const s = new Float32Array(B);
    for (let k = 0; k < B; k++) {
      let t = 0;
      let c = 0;
      for (let j = k - half; j <= k + half; j++)
        if (j >= 0 && j < B) {
          t += this.sum[j];
          c++;
        }
      s[k] = db(t / c);
    }
    let kPk = Math.floor(300 / binHz);
    for (let k = kPk; k <= Math.min(B - 1, Math.ceil(3000 / binHz)); k++) if (s[k] > s[kPk]) kPk = k;
    const thr = Math.max(s[kPk] - 25, this.noiseDb + 6);
    // naar buiten tot het spectrum ≥ 100 Hz onder de drempel blijft
    const gap = Math.max(2, Math.round(100 / binHz));
    let lo = kPk;
    for (let k = kPk, miss = 0; k > 0 && miss < gap; k--) {
      if (s[k] >= thr) {
        lo = k;
        miss = 0;
      } else miss++;
    }
    let hi = kPk;
    for (let k = kPk, miss = 0; k < B && miss < gap; k++) {
      if (s[k] >= thr) {
        hi = k;
        miss = 0;
      } else miss++;
    }
    const lowHz = Math.round((lo * binHz) / 10) * 10;
    const highHz = Math.round(((hi + 1) * binHz) / 10) * 10;
    return { lowHz, highHz, limitedByFilter: highHz >= this.filter[1] - 80 };
  }
}

/** Naam van een signaalsoort voor het scherm. */
export function kindLabel(c: Component): string {
  switch (c.kind) {
    case "carrier":
      return "draaggolf";
    case "cw":
      return "CW";
    case "rtty":
      return `RTTY ${c.shiftHz} Hz · ${c.baud === 45.45 ? "45" : c.baud} Bd`;
    case "psk31":
      return "PSK31";
    case "psk63":
      return "PSK63";
    case "ft8":
      return "FT8?";
    case "ft4":
      return "FT4?";
    case "voice":
      return "spraak";
    case "am":
      return "AM-signaal";
  }
}

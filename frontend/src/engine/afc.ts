// AFC: de VFO volgt het signaal binnen de filterbandbreedte, zodat ontvangen én
// zenden precies op de frequentie van het tegenstation liggen.
//  - CW: op basis van de toonhoogte die de CW-decoder van de engine volgt.
//  - RTTY: op basis van een toonzoeker over de ontvangen audio (mark + space).
// Bijsturen gebeurt rustig (max. 1× per seconde, nooit tijdens zenden) en alleen
// als het signaal duidelijk genoeg is.

import { type EngineClient, passbandHz, Signal } from "./client";
import type { RttySettings } from "./rtty";
import type { CwDecoded } from "./wire";

const KEY = "boltstation.afc";
const LAST_KEY = "boltstation.afcLast";

/** AFC aan/uit, gedeeld tussen vensters. */
export const afcOn = new Signal<boolean>(typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1");
export function setAfc(on: boolean) {
  afcOn.set(on);
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* niet erg */
  }
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) afcOn.set(e.newValue === "1");
  });

/** Eén bijsturing per seconde over alle vensters samen. */
function mayAdjust() {
  const last = Number(localStorage.getItem(LAST_KEY) ?? 0);
  if (Date.now() - last < 1000) return false;
  localStorage.setItem(LAST_KEY, String(Date.now()));
  return true;
}

function canTune(engine: EngineClient) {
  const s = engine.state.get();
  const m = engine.mox.get();
  return s && s.status === "Connected" && !m.mox && !m.tun ? s : null;
}

// CW-AFC rustig houden: niet op één meting sturen, maar op de mediaan van de
// laatste ~2 s; alleen als die metingen stabiel zijn; daarna even wachten tot
// de decoder de nieuwe toon volgt (anders stuurt hij op oude metingen door en
// zigzagt het spoor in de waterval). Kleine stappen, kleine afwijkingen met rust.
const CW_WINDOW_MS = 2000;
const CW_HOLD_MS = 2500;
const cwTrack = { samples: [] as { t: number; hz: number }[], holdUntil: 0, lastVfo: 0 };

const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * CW: decoder volgt toon `pitchHz`; die moet op de CW-toonhoogte liggen.
 * `force` = eenmalig nuldraaien (knop), ook als AFC uit staat.
 */
export function cwAfcStep(engine: EngineClient, d: CwDecoded, force = false): number | null {
  const s = canTune(engine);
  if (!s || (s.mode !== "CWU" && s.mode !== "CWL")) return null;
  if (!force && !afcOn.get()) return null;
  if (!d.pitchHz) return null;
  const now = Date.now();
  // VFO door iets anders verzet (knop, MIDI, ander venster): opnieuw beginnen
  if (cwTrack.lastVfo && Math.abs(s.vfoHz - cwTrack.lastVfo) > 1) {
    cwTrack.samples = [];
    cwTrack.holdUntil = Math.max(cwTrack.holdUntil, now + 1500);
  }
  cwTrack.lastVfo = s.vfoHz;
  const pitch = s.cwPitchHz ?? 600;
  const halfBw = Math.abs(s.filterHighHz - s.filterLowHz) / 2;
  const apply = (err: number) => {
    const step = Math.round(err);
    const delta = s.mode === "CWU" ? step : -step;
    cwTrack.samples = [];
    cwTrack.holdUntil = now + CW_HOLD_MS;
    cwTrack.lastVfo = s.vfoHz + delta;
    void engine.setVfo(s.vfoHz + delta);
    return delta;
  };

  // `locked` = de zoeker van de decoder heeft een signaal vast (geen handmatige toon)
  const good = (d.locked || d.confidence >= 0.55) && d.snrDb >= 6;
  if (now >= cwTrack.holdUntil && good) {
    cwTrack.samples.push({ t: now, hz: d.pitchHz });
  }
  cwTrack.samples = cwTrack.samples.filter((x) => now - x.t <= CW_WINDOW_MS);

  if (force) {
    // knop: mediaan van wat we hebben, anders de huidige meting; in één keer
    const hz = cwTrack.samples.length >= 3 ? median(cwTrack.samples.map((x) => x.hz)) : d.pitchHz;
    const err = hz - pitch;
    if (Math.abs(err) < 3 || Math.abs(err) > halfBw + 50) return null;
    return apply(err);
  }

  if (now < cwTrack.holdUntil) return null;
  const xs = cwTrack.samples;
  if (xs.length < 6 || xs[xs.length - 1].t - xs[0].t < CW_WINDOW_MS * 0.7) return null;
  const hzs = xs.map((x) => x.hz);
  const med = median(hzs);
  const spread = median(hzs.map((h) => Math.abs(h - med))); // MAD
  if (spread > 12) return null; // metingen springen: niet sturen
  const err = med - pitch; // positief = toon te hoog
  if (Math.abs(err) < 10 || Math.abs(err) > halfBw + 50) return null;
  if (!mayAdjust()) return null;
  return apply(Math.max(-25, Math.min(25, err * 0.5)));
}

// ── RTTY ────────────────────────────────────────────────────────────────

/**
 * Verzamelt audio en zoekt het toonpaar (mark + space) rond de ingestelde tonen.
 *
 * Werkwijze: spectrum (FFT) van de laatste ~1 s, afgevlakt over ongeveer de
 * bandbreedte van één toon (±0,45 × baudrate). Voor elke kandidaat-verschuiving
 * telt de ZWAKSTE van de twee tonen (min). Daardoor kan de AFC niet meer één
 * shift naast het signaal vastlopen: daar staat maar één echte toon in het paar,
 * en de andere is ruis. (Het oude meetkundige gemiddelde over twee smalle
 * Goertzel-punten koos dat bij een zwak signaal met veel mark/idle wel.)
 */
export class RttyAfc {
  private buf: Float32Array = new Float32Array(0);
  private rate = 48000;
  /** audio tot dit tijdstip negeren (oude audio van vóór een VFO-verschuiving) */
  private holdUntil = 0;
  /** vorige schatting, voor de consistentie-eis */
  private prev: number | null = null;
  /** laatst gevonden afwijking van het midden in Hz (+ = hogere audio), of null */
  lastOffset: number | null = null;

  /** na bijsturen: oude audio weggooien en even wachten tot de nieuwe frequentie doorkomt */
  reset(holdMs = 0) {
    this.buf = new Float32Array(0);
    this.lastOffset = null;
    this.prev = null;
    this.holdUntil = Date.now() + holdMs;
  }

  push(samples: Float32Array, rate: number) {
    if (Date.now() < this.holdUntil) return;
    this.rate = rate;
    const keep = Math.round(rate * 1.0);
    const total = this.buf.length + samples.length;
    const n = new Float32Array(Math.min(keep, total));
    if (samples.length >= n.length) n.set(samples.subarray(samples.length - n.length));
    else {
      const fromOld = n.length - samples.length;
      n.set(this.buf.subarray(this.buf.length - fromOld));
      n.set(samples, fromOld);
    }
    this.buf = n;
  }

  /** Afgevlakt vermogensspectrum (decimatie naar ~12 kHz). */
  private spectrum(smoothHz: number, fLo: number, fHi: number) {
    const dec = Math.max(1, Math.round(this.rate / 12000));
    const fs = this.rate / dec;
    const m = Math.floor(this.buf.length / dec);
    let N = 1;
    while (N < m) N <<= 1;
    N = Math.max(N, 8192);
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    for (let i = 0; i < m; i++) {
      let acc = 0;
      for (let k = 0; k < dec; k++) acc += this.buf[i * dec + k];
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (m - 1)); // Hann
      re[i] = (acc / dec) * w;
    }
    fftInPlace(re, im);
    const half = N >> 1;
    const binHz = fs / N;
    const p = new Float32Array(half);
    for (let i = 0; i < half; i++) p[i] = re[i] * re[i] + im[i] * im[i];
    // afvlakken met een Hann-kern van ±smoothHz (één toon met keying-zijbanden)
    const kw = Math.max(1, Math.round(smoothHz / binHz));
    const kern: number[] = [];
    for (let k = -kw; k <= kw; k++) kern.push(0.5 + 0.5 * Math.cos((Math.PI * k) / (kw + 1)));
    const sm = new Float32Array(half);
    const i0 = Math.max(kw, Math.floor(fLo / binHz));
    const i1 = Math.min(half - kw, Math.ceil(fHi / binHz));
    for (let i = i0; i < i1; i++) {
      let a = 0;
      for (let k = -kw; k <= kw; k++) a += p[i + k] * kern[k + kw];
      sm[i] = a;
    }
    return { sm, binHz };
  }

  /** Afwijking van het toonpaar t.o.v. de instellingen, of null als er geen duidelijk signaal is. */
  estimate(s: RttySettings, searchHz: number, needConsistent = false): number | null {
    if (this.buf.length < this.rate * 0.7) return (this.lastOffset = null);
    const { sm, binHz } = this.spectrum(Math.max(10, s.baud * 0.45), s.lowHz - searchHz - 100, s.lowHz + s.shiftHz + searchHz + 100);
    const at = (hz: number) => {
      const x = hz / binHz;
      const i = Math.floor(x);
      if (i < 0 || i + 1 >= sm.length) return 0;
      return sm[i] + (sm[i + 1] - sm[i]) * (x - i);
    };
    const lo = s.lowHz;
    const hi = s.lowHz + s.shiftHz;
    const score = (off: number) => Math.min(at(lo + off), at(hi + off));
    let best = -1;
    let bestOff = 0;
    for (let off = -searchHz; off <= searchHz; off += 1) {
      const v = score(off);
      if (v > best) {
        best = v;
        bestOff = off;
      }
    }
    // ruisvloer: mediaan van het afgevlakte spectrum over het zoekgebied
    const vals: number[] = [];
    for (let hz = lo - searchHz - 60; hz <= hi + searchHz + 60; hz += 2) vals.push(at(hz));
    vals.sort((a, b) => a - b);
    const noise = vals[Math.floor(vals.length / 2)] || 1e-12;
    if (best < noise * 4) {
      this.prev = null;
      return (this.lastOffset = null);
    }
    // parabolisch verfijnen
    const a = score(bestOff - 1);
    const c = score(bestOff + 1);
    const d = a - 2 * best + c;
    const fine = d < 0 ? bestOff + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : bestOff;
    const off = Math.round(fine);
    // pas bijsturen als twee metingen na elkaar het eens zijn
    const ok = !needConsistent || (this.prev != null && Math.abs(this.prev - off) <= 8);
    this.prev = off;
    this.lastOffset = off;
    return ok ? off : null;
  }
}

/** Radix-2 FFT, ter plekke. */
export function fftInPlace(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/**
 * RTTY: VFO zo verschuiven dat het toonpaar op de ingestelde tonen valt.
 * LSB/DIGL: hogere audio = lagere RF; USB/DIGU andersom.
 */
export function rttyAfcStep(engine: EngineClient, afc: RttyAfc, s: RttySettings, force = false): number | null {
  const st = canTune(engine);
  if (!st || (!force && !afcOn.get())) return null;
  const pb = passbandHz(st);
  const search = Math.max(40, Math.min(250, (pb.high - pb.low) / 2 - s.shiftHz / 2));
  // automatisch: alleen als twee metingen na elkaar het eens zijn
  const off = afc.estimate(s, search, !force);
  if (off == null || Math.abs(off) < 4) return null;
  if (!force && !mayAdjust()) return null;
  // automatisch rustig volgen (max. 60 Hz per stap); de knop zet hem in één keer goed
  const step = force ? Math.round(off) : Math.max(-60, Math.min(60, Math.round(off * 0.7)));
  const lsb = st.mode === "DIGL" || st.mode === "LSB";
  const delta = lsb ? -step : step;
  void engine.setVfo(st.vfoHz + delta);
  // audio die nog onderweg is komt van vóór de verschuiving: even overslaan
  afc.reset(600);
  return delta;
}


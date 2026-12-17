// Signaalherkenning: wat voor signaal zit er in een stuk audio?
//
// Werkwijze: kenmerken meten en vergelijken met een tabel van bekende signalen.
//  - spectrogram → bezette band, bandbreedte, gebruikte tonen (FSK/MFSK) en
//    tegelijk klinkende tonen (OFDM/multitone)
//  - complexe basisband rond het midden → omhullende (constant of niet),
//    momentane frequentie (FSK-shift, FM-beeld), symboolsnelheid (spectraallijn),
//    PSK-orde (lijn in z², z⁴, z⁸), herhalingen (bursts, sync, radar, frames)
//  - korte spectrogrammen → frequentieveeg (chirp/radar)
//
// Werkt op audio van 12 kHz (gewone ontvangst, tot ≈ 6 kHz) of 24 kHz
// (breedband, tot 10 kHz). Geeft kandidaten met een zekerheid (0…1).

import { fftInPlace } from "./afc";
import { T } from "../i18n";

export type SigFamily = "amateur" | "utility" | "militair" | "radar" | "omroep" | "onbekend";

export interface SigCandidate {
  /** korte naam, bv. "STANAG 4285" */
  name: string;
  family: SigFamily;
  /** 0…1 */
  confidence: number;
  /** uitleg in woorden (Nederlands; de interface vertaalt) */
  detail: string;
  /** naar welke decoder van BoltStation, als die er is */
  decoder?: "rtty" | "psk" | "hell" | "sstv" | "cw" | "ft8";
}

export interface SigFeatures {
  /** midden en grenzen (audio-Hz) */
  hz: number;
  lowHz: number;
  highHz: number;
  widthHz: number;
  snrDb: number;
  /** fractie van de tijd dat het signaal er is */
  onFrac: number;
  /** omhullende: variatiecoëfficiënt als het signaal er is (≈0 = constant: FSK/FM) */
  envCv: number;
  /** fractie van de tijd dat de omhullende boven 30% van de piek is (gekeyd/gepulst < 0,8) */
  duty: number;
  /** gebruikte tonen (Hz) en hun onderlinge afstand */
  tones: number[];
  spacingHz: number;
  /** hoe duidelijk het spectrum een kam van tonen is (0…1) */
  combStrength: number;
  /** spreiding per moment: totale energie / energie in de sterkste toon (≈ aantal tegelijk klinkende tonen) */
  simul: number;
  /** symboolsnelheid (Bd) en hoe duidelijk */
  baud: number;
  baudStrength: number;
  /** pixel-/keyingsnelheid van aan/uit-signalen (Hz), 0 = geen */
  keyBaud: number;
  /** sterkte van de lijn in z², z⁴, z⁸ (0…1) */
  psk2: number;
  psk4: number;
  psk8: number;
  /** fractie van de tijd dat de momentane frequentie binnen ±10% van de breedte rond het midden ligt (PSK hoog, FSK laag) */
  fiCenter: number;
  /** FSK met twee tonen: shift (Hz) */
  shiftHz: number;
  /** herhaling van de omhullende (Hz) en sterkte */
  repHz: number;
  repStrength: number;
  /** langzame herhaling (bursts, secondepulsen): periode (s) en sterkte */
  burstS: number;
  burstStrength: number;
  /** veeg in Hz/s (0 = geen) */
  sweepHzS: number;
  /** FM-beeld: fractie van de tijd onder 1350 Hz (sync) en lijnperiode (s) */
  fmBand: boolean;
  /** fractie van de tijd dat de momentane frequentie in 1050…2450 Hz ligt */
  fmInBand: number;
  syncFrac: number;
  linePeriodS: number;
  /** pulsen in het hele venster: herhaling (Hz), sterkte, fractie van de tijd aan, breedte (Hz) */
  pulseRepHz: number;
  pulseStrength: number;
  pulseDuty: number;
  pulseWidthHz: number;
  /** frameperiode van een 2400 Bd-signaal (symbolen), 0 = niet gevonden */
  frameSymbols: number;
}

export interface SigIdResult {
  features: SigFeatures | null;
  candidates: SigCandidate[];
}

// ── hulpjes ─────────────────────────────────────────────────────────────

const db = (p: number) => 10 * Math.log10(p + 1e-20);
const near = (v: number, ref: number, tol: number) => Math.abs(v - ref) <= tol * ref;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function percentile(a: ArrayLike<number>, q: number): number {
  const s = Array.from(a).sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))] : 0;
}
function median(a: number[]) {
  return percentile(a, 0.5);
}
/** Toonafstand uit een lijst tonen, ook als er tonen ontbreken (afstanden van 2×, 3× tellen mee). */
function toneSpacing(t: number[]): number {
  const d = t.slice(1).map((f, i) => f - t[i]);
  if (!d.length) return 0;
  const unit = percentile(d, 0.25);
  if (unit <= 0) return 0;
  const est = d.map((v) => v / Math.max(1, Math.round(v / unit)));
  return median(est);
}
const pow2 = (n: number) => 1 << Math.ceil(Math.log2(Math.max(2, n)));

function hann(n: number) {
  return Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
}

function lowpass(taps: number, cutoff: number /* fractie van fs */): Float32Array {
  const h = new Float32Array(taps);
  const mid = (taps - 1) / 2;
  let s = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - mid;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    s += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= s;
  return h;
}

/** Spectrum (vermogen) van een reëel signaal, lengte n (macht van 2). */
function powerSpectrum(x: ArrayLike<number>, n: number): Float32Array {
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const m = Math.min(n, x.length);
  let mean = 0;
  for (let i = 0; i < m; i++) mean += x[i];
  mean /= m || 1;
  const w = hann(m);
  for (let i = 0; i < m; i++) re[i] = (x[i] - mean) * w[i];
  fftInPlace(re, im);
  const p = new Float32Array(n / 2);
  for (let k = 0; k < n / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
  return p;
}

/** Sterkste spectraallijn tussen f0 en f1 (Hz): frequentie en piek/achtergrond-verhouding. */
function strongestLine(p: Float32Array, binHz: number, f0: number, f1: number): { hz: number; ratio: number } {
  const k0 = Math.max(4, Math.floor(f0 / binHz));
  const k1 = Math.min(p.length - 5, Math.ceil(f1 / binHz));
  const cs = new Float64Array(p.length + 1);
  for (let k = 0; k < p.length; k++) cs[k + 1] = cs[k] + p[k];
  const sum = (a: number, b: number) => cs[Math.min(p.length, b + 1)] - cs[Math.max(0, a)];
  let best = -1;
  let bestRatio = 0;
  for (let k = k0; k <= k1; k++) {
    if (p[k] < p[k - 1] || p[k] < p[k + 1]) continue;
    // achtergrond: gemiddelde in ±15% (min. 12 bins), zonder de lijn zelf
    const w = Math.max(12, Math.round(k * 0.15));
    const a = Math.max(1, k - w);
    const b = Math.min(p.length - 1, k + w);
    const bg = (sum(a, b) - sum(k - 3, k + 3)) / (b - a + 1 - 7) || 1e-20;
    const r = (p[k] + 0.5 * (p[k - 1] + p[k + 1])) / bg;
    if (r > bestRatio) {
      bestRatio = r;
      best = k;
    }
  }
  if (best < 0) return { hz: 0, ratio: 0 };
  const a = p[best - 1];
  const b = p[best];
  const c = p[best + 1];
  const d = (a - c) / (2 * (a - 2 * b + c) || 1);
  return { hz: (best + (Number.isFinite(d) && Math.abs(d) < 1 ? d : 0)) * binHz, ratio: bestRatio };
}

/** Sterkste periodiciteit in [minLag, maxLag] (monsters): vertraging en sterkte (0…1). */
function periodicity(x: Float32Array, minLag: number, maxLag: number): { lag: number; strength: number } {
  const m = x.reduce((a, b) => a + b, 0) / (x.length || 1);
  const y = x.map((v) => v - m);
  // via FFT: autocorrelatie = IFFT(|X|²)
  const n = pow2(2 * y.length);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  re.set(y);
  fftInPlace(re, im);
  for (let k = 0; k < n; k++) {
    re[k] = re[k] * re[k] + im[k] * im[k];
    im[k] = 0;
  }
  fftInPlace(re, im); // reëel en symmetrisch: de voorwaartse FFT is hier gelijk aan de inverse (op schaal na)
  const r0 = re[0] || 1e-20;
  let best = 0;
  let bestV = -1;
  const hi = Math.min(maxLag, y.length - 2);
  for (let l = Math.max(2, minLag); l <= hi; l++) {
    // correctie voor het kleiner wordende overlapgebied
    const v = (re[l] / r0) * (y.length / (y.length - l));
    if (v > bestV && re[l] >= re[l - 1] && re[l] >= re[l + 1]) {
      bestV = v;
      best = l;
    }
  }
  // liever de grondperiode dan een veelvoud
  for (let l = Math.max(2, minLag); l < best; l++) {
    const v = (re[l] / r0) * (y.length / (y.length - l));
    if (v >= 0.85 * bestV && re[l] >= re[l - 1] && re[l] >= re[l + 1]) return { lag: l, strength: clamp01(v) };
  }
  return { lag: best, strength: clamp01(bestV) };
}

// ── kenmerken meten ──────────────────────────────────────────────────────

export function measure(x: Float32Array, fs: number, opts: { focusHz?: number; band?: [number, number] } = {}): SigFeatures | null {
  if (x.length < fs * 2) return null;
  // 0. pulsen in het hele venster (radar): energie per 0,5 ms
  const pb = Math.max(1, Math.round(fs * 0.001));
  const pe0 = new Float32Array(Math.floor(x.length / pb));
  for (let i = 0; i < pe0.length; i++) {
    let s = 0;
    for (let j = 0; j < pb; j++) s += x[i * pb + j] * x[i * pb + j];
    pe0[i] = s;
  }
  const pRate = fs / pb;
  const pMed = percentile(pe0, 0.5);
  const pTop = percentile(pe0, 0.995);
  const pThr = pMed + 0.25 * (pTop - pMed);
  const pContrast = pTop / (pMed || 1e-20);
  const pulseDuty = pe0.filter((v) => v > pThr).length / (pe0.length || 1);
  const pp = periodicity(pe0, Math.floor(pRate / 250), Math.ceil(pRate / 4));
  const pulseRepHz = pp.lag ? pRate / pp.lag : 0;
  let pulseWidthHz = 0;
  if (pulseDuty < 0.4 && pp.strength > 0.3 && pContrast > 6) {
    // spectrum van alleen de pulsen
    const g = new Float32Array(x.length);
    for (let i = 0; i < pe0.length; i++) if (pe0[i] > pThr) for (let j = 0; j < pb; j++) g[i * pb + j] = x[i * pb + j];
    const n2 = pow2(Math.min(x.length, fs));
    const P = new Float32Array(n2 / 2);
    for (let s = 0; s + n2 <= g.length; s += n2) {
      const q = powerSpectrum(g.subarray(s, s + n2), n2);
      for (let k = 0; k < P.length; k++) P[k] += q[k];
    }
    // gladstrijken over ≈ 50 Hz en de breedte op −15 dB
    const sm = Math.max(1, Math.round(50 / (fs / n2)));
    let pk2 = 0;
    const Q = new Float32Array(P.length);
    for (let k = 0; k < P.length; k++) {
      let s = 0;
      for (let j = Math.max(0, k - sm); j <= Math.min(P.length - 1, k + sm); j++) s += P[j];
      Q[k] = s;
      if (k * (fs / n2) > 100) pk2 = Math.max(pk2, Q[k]);
    }
    let lo = -1;
    let hi = -1;
    for (let k = 0; k < Q.length; k++) if (k * (fs / n2) > 100 && Q[k] > pk2 * 0.03) {
      if (lo < 0) lo = k;
      hi = k;
    }
    pulseWidthHz = lo >= 0 ? (hi - lo) * (fs / n2) : 0;
  }

  // 1. grof spectrogram (≈ 12 Hz per bin)
  const N = fs >= 20000 ? 2048 : 1024;
  const hop = N / 4;
  const binHz = fs / N;
  const B = N / 2;
  const w = hann(N);
  const frames: Float32Array[] = [];
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  for (let s = 0; s + N <= x.length; s += hop) {
    for (let i = 0; i < N; i++) {
      re[i] = x[s + i] * w[i];
      im[i] = 0;
    }
    fftInPlace(re, im);
    const p = new Float32Array(B);
    for (let k = 0; k < B; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    frames.push(p);
  }
  const T = frames.length;
  const M = new Float32Array(B);
  for (const p of frames) for (let k = 0; k < B; k++) M[k] += p[k] / T;
  const band = opts.band ?? [100, Math.min(fs / 2 - 200, fs >= 20000 ? 10500 : 5800)];
  const kb0 = Math.max(2, Math.floor(band[0] / binHz));
  const kb1 = Math.min(B - 3, Math.ceil(band[1] / binHz));
  const noise = (percentile(M.subarray(kb0, kb1 + 1), 0.05) || 1e-20) * 1.1;

  // 2. bezette gebieden: licht gladgestreken spectrum ≥ 2,5 dB boven de ruis, gaten tot 80 Hz samenvoegen
  const Msm = Float32Array.from(M, (_, k) => (M[k - 2] ?? M[k]) * 0.1 + (M[k - 1] ?? M[k]) * 0.2 + M[k] * 0.4 + (M[k + 1] ?? M[k]) * 0.2 + (M[k + 2] ?? M[k]) * 0.1);
  const thr = noise * 1.8;
  const gap = Math.ceil(80 / binHz);
  const regions: { k0: number; k1: number; e: number }[] = [];
  let cur: { k0: number; k1: number; e: number } | null = null;
  let lastOn = -1e9;
  for (let k = kb0; k <= kb1; k++) {
    if (Msm[k] > thr) {
      if (cur && k - lastOn <= gap) cur.k1 = k;
      else {
        cur = { k0: k, k1: k, e: 0 };
        regions.push(cur);
      }
      lastOn = k;
    }
  }
  for (const r of regions) for (let k = r.k0; k <= r.k1; k++) r.e += Math.max(0, M[k] - noise);
  let reg = regions.length ? regions.reduce((a, b) => (b.e > a.e ? b : a)) : { k0: kb0, k1: kb1, e: 0 };
  if (opts.focusHz !== undefined) {
    const kf = opts.focusHz / binHz;
    const inside = regions.find((r) => kf >= r.k0 - 3 && kf <= r.k1 + 3);
    if (inside) reg = inside;
  }
  let { k0, k1 } = reg;
  // randen tot −26 dB onder de top (sterke signalen hebben lange flanken)
  let top = 0;
  for (let k = k0; k <= k1; k++) top = Math.max(top, M[k]);
  const edge = Math.max(top * 0.0025, noise * 1.8);
  while (k0 < k1 && Msm[k0] < edge) k0++;
  while (k1 > k0 && Msm[k1] < edge) k1--;
  let ce = 0;
  let cw = 0;
  for (let k = k0; k <= k1; k++) {
    const v = Math.max(0, M[k] - noise);
    ce += v;
    cw += v * k;
  }
  const hz = (cw / (ce || 1)) * binHz;
  const lowHz = k0 * binHz;
  const highHz = (k1 + 1) * binHz;
  const widthHz = highHz - lowHz;
  const snrDb = db(ce / (k1 - k0 + 1)) - db(noise);

  // 3. fijn gemiddeld spectrum (≈ 1,5 Hz per bin): kam van tonen
  const NH = Math.min(pow2(fs / 1.5), pow2(x.length / 2));
  const hb = fs / NH;
  const MH = new Float32Array(NH / 2);
  for (let s = 0; s + NH <= x.length; s += NH / 2) {
    const p = powerSpectrum(x.subarray(s, s + NH), NH);
    for (let k = 0; k < MH.length; k++) MH[k] += p[k];
  }
  const h0 = Math.max(3, Math.floor(lowHz / hb));
  const h1 = Math.min(MH.length - 4, Math.ceil(highHz / hb));
  const hNoise = percentile(MH.subarray(Math.max(2, Math.floor(band[0] / hb)), Math.min(MH.length - 1, Math.ceil(band[1] / hb))), 0.05) * 1.1 || 1e-20;
  // autocorrelatie van het spectrum binnen het gebied → afstand tussen de tonen
  let spacingHz = 0;
  let combStrength = 0;
  {
    // log-spectrum min zijn eigen glijdend gemiddelde: alleen de fijne structuur blijft over
    const lg = Float32Array.from(MH.subarray(h0, h1 + 1), (v) => Math.log(v + hNoise * 0.01));
    const wl = Math.max(6, Math.round(lg.length / 8));
    const cs = new Float64Array(lg.length + 1);
    for (let i = 0; i < lg.length; i++) cs[i + 1] = cs[i] + lg[i];
    const seg = new Float32Array(lg.length);
    for (let i = 0; i < lg.length; i++) {
      const a = Math.max(0, i - wl);
      const b = Math.min(lg.length, i + wl + 1);
      seg[i] = lg[i] - (cs[b] - cs[a]) / (b - a);
    }
    let e0 = 0;
    for (const v of seg) e0 += v * v;
    const ac = (l: number) => {
      let s = 0;
      for (let i = 0; i + l < seg.length; i++) s += seg[i] * seg[i + l];
      return (s / (e0 || 1)) * (seg.length / (seg.length - l));
    };
    const maxLag = Math.floor(seg.length / 2);
    const acs = new Float32Array(maxLag + 2);
    for (let l = 1; l <= maxLag + 1; l++) acs[l] = ac(l);
    let best = 0;
    let bestV = 0;
    for (let l = 2; l <= maxLag; l++) if (acs[l] > acs[l - 1] && acs[l] >= acs[l + 1] && acs[l] > bestV) {
      bestV = acs[l];
      best = l;
    }
    // ook het dal ervoor moet er zijn (anders is het de flank van één bult)
    const dipTo = (l: number) => {
      let d = 1;
      for (let j = 1; j < l; j++) d = Math.min(d, acs[j]);
      return acs[l] - d;
    };
    for (let l = 2; l < best; l++) if (acs[l] > acs[l - 1] && acs[l] >= acs[l + 1] && acs[l] >= 0.6 * bestV && dipTo(l) > 0.08) {
      best = l;
      bestV = acs[l];
      break;
    }
    if (best && dipTo(best) > 0.08) {
      // parabool
      const d = (acs[best - 1] - acs[best + 1]) / (2 * (acs[best - 1] - 2 * acs[best] + acs[best + 1]) || 1);
      spacingHz = (best + (Number.isFinite(d) && Math.abs(d) < 1 ? d : 0)) * hb;
      combStrength = clamp01(bestV);
    }
  }
  // tonen: pieken in het (licht gladgestreken) fijne spectrum
  const sw = spacingHz ? Math.max(0, Math.round(spacingHz / 4 / hb)) : 0;
  const MS = new Float32Array(MH.length);
  for (let k = h0 - 3; k <= h1 + 3; k++) {
    let s = 0;
    let n = 0;
    for (let j = -sw; j <= sw; j++) if (MH[k + j] !== undefined) {
      s += MH[k + j];
      n++;
    }
    MS[k] = s / (n || 1);
  }
  let hMax = 0;
  for (let k = h0; k <= h1; k++) hMax = Math.max(hMax, MS[k]);
  const nbh = spacingHz ? Math.max(2, Math.round((0.4 * spacingHz) / hb)) : 2;
  let tones: number[] = [];
  for (let k = h0; k <= h1; k++) {
    const v = MS[k];
    if (v < hNoise * 10 || v < hMax * 0.02) continue;
    let isMax = true;
    for (let j = 1; j <= nbh && isMax; j++) if ((MS[k - j] ?? 0) > v || (MS[k + j] ?? 0) > v) isMax = false;
    if (!isMax) continue;
    const a = MS[k - 1];
    const c = MS[k + 1];
    const d = (a - c) / (2 * (a - 2 * v + c) || 1);
    const f = (k + (Number.isFinite(d) && Math.abs(d) < 1 ? d : 0)) * hb;
    if (!tones.length || f - tones[tones.length - 1] > nbh * hb) tones.push(f);
  }

  // veel tonen: de mediane afstand is betrouwbaarder dan de kam
  if (tones.length >= 5) {
    const md = toneSpacing(tones);
    if (!spacingHz || Math.abs(spacingHz - md) > 0.06 * md) spacingHz = md;
  }

  // 4. per frame: aan/uit en hoeveel van de energie in één toon zit
  const E = new Float32Array(T);
  for (let t = 0; t < T; t++) for (let k = k0; k <= k1; k++) E[t] += frames[t][k];
  const eNoise = noise * (k1 - k0 + 1);
  const eOn = Math.max(eNoise * 3, percentile(E, 0.9) * 0.12);
  const on = Array.from(E, (e) => e > eOn);
  const onFrac = on.filter(Boolean).length / T;
  const wb = Math.max(3, spacingHz ? Math.round(spacingHz / binHz) : 3);
  const spread: number[] = [];
  for (let t = 0; t < T; t++) {
    if (!on[t]) continue;
    const p = frames[t];
    let run = 0;
    let mx = 0;
    for (let k = k0; k <= k1; k++) {
      run += p[k];
      if (k - wb >= k0) run -= p[k - wb];
      if (run > mx) mx = run;
    }
    spread.push(E[t] / (mx || 1));
  }
  const simul = spread.length ? median(spread) : 0;

  // 5. complexe basisband rond het midden
  let half = widthHz / 2 + Math.min(400, Math.max(40, widthHz * 0.4));
  // mogelijk FM-beeld (SSTV): de sync op 1200 Hz moet erin blijven
  if (hz > 1600 && hz < 2150 && widthHz < 1800) half = Math.max(half, hz - 1100);
  const D = Math.max(1, Math.floor(fs / (3 * (half * 2 + 100))));
  const fsb = fs / D;
  const taps = 8 * D + 1;
  const h = lowpass(taps, Math.min(0.45, (half + 30) / fs));
  const L = Math.floor((x.length - taps) / D);
  const zr = new Float32Array(L);
  const zi = new Float32Array(L);
  const wc = (2 * Math.PI * hz) / fs;
  for (let n = 0; n < L; n++) {
    let sr = 0;
    let si = 0;
    const base = n * D;
    for (let j = 0; j < taps; j++) {
      const v = x[base + j] * h[j];
      const ph = wc * (base + j);
      sr += v * Math.cos(ph);
      si -= v * Math.sin(ph);
    }
    zr[n] = sr;
    zi[n] = si;
  }
  const amp = Float32Array.from(zr, (r, i) => Math.hypot(r, zi[i]));
  const aThr = percentile(amp, 0.99) * 0.3;
  let onN = 0;
  let am = 0;
  for (const a of amp) if (a > aThr) {
    onN++;
    am += a;
  }
  am /= onN || 1;
  let av = 0;
  for (const a of amp) if (a > aThr) av += (a - am) * (a - am);
  const duty = onN / (L || 1);
  const envCv = Math.sqrt(av / (onN || 1)) / (am || 1);

  // momentane frequentie (absoluut, Hz)
  const fi = new Float32Array(L);
  for (let n = 1; n < L; n++) {
    const dr = zr[n] * zr[n - 1] + zi[n] * zi[n - 1];
    const di = zi[n] * zr[n - 1] - zr[n] * zi[n - 1];
    fi[n] = hz + (Math.atan2(di, dr) * fsb) / (2 * Math.PI);
  }
  fi[0] = fi[1];
  // gladgestreken over ≈ 1 ms (voor FM-beeld en het midden)
  const fis = new Float32Array(L);
  {
    const m = Math.max(1, Math.round(fsb * 0.0005));
    const cs2 = new Float64Array(L + 1);
    for (let n = 0; n < L; n++) cs2[n + 1] = cs2[n] + fi[n];
    for (let n = 0; n < L; n++) {
      const a = Math.max(0, n - m);
      const b = Math.min(L, n + m + 1);
      fis[n] = (cs2[b] - cs2[a]) / (b - a);
    }
  }

  // symboolsnelheid: lijn in de omhullende² of in de frequentiesprongen
  // (pauzes opgevuld met het gemiddelde, zodat het burstritme geen lijnen geeft)
  // symboolsnelheid: lijn in de omhullende² of in de frequentiesprongen
  // (pauzes opgevuld met het gemiddelde, zodat het burstritme geen lijnen geeft;
  //  de frequentie op een paar schalen gladgestreken, zodat ook zwakke FSK werkt)
  const env2raw = Float32Array.from(amp, (a) => a * a);
  // 'aan' met een marge van ≈ 3 ms rond elke pauze, zodat de randen van bursts geen sprongen geven
  //  (alleen pauzes langer dan 5 ms; korte dips bij PSK-overgangen tellen als 'aan')
  const gapMask = new Uint8Array(L);
  {
    const minGap = Math.round(fsb * 0.005);
    const gM = Math.max(1, Math.round(fsb * 0.003));
    let st = -1;
    for (let n = 0; n <= L; n++) {
      const below = n < L && amp[n] <= aThr;
      if (below && st < 0) st = n;
      else if (!below && st >= 0) {
        if (n - st >= minGap) for (let j = Math.max(0, st - gM); j < Math.min(L, n + gM); j++) gapMask[j] = 1;
        st = -1;
      }
    }
  }
  const isOn = (n: number) => !gapMask[n];
  const env2 = new Float32Array(L);
  for (let n = 0; n < L; n++) env2[n] = isOn(n) ? env2raw[n] : am * am;
  const maxBaud = Math.min(3000, fsb / 2.2, widthHz * 1.3 + 10);
  const nb = Math.min(pow2(L), pow2(fsb * 4));
  const csF = new Float64Array(L + 1);
  for (let n = 0; n < L; n++) csF[n + 1] = csF[n] + fi[n];
  const lines: { hz: number; ratio: number; spec: Float32Array; hi: number }[] = [];
  {
    const pe = powerSpectrum(env2, nb);
    lines.push({ ...strongestLine(pe, fsb / nb, 3, maxBaud), spec: pe, hi: maxBaud });
  }
  for (const mw of new Set([Math.max(0, Math.round((fsb * 0.08) / (widthHz || 1))), Math.round(fsb * 0.001), Math.round(fsb * 0.004)])) {
    const hiB = Math.min(maxBaud, mw ? fsb / (4 * mw) : maxBaud);
    if (hiB < 5) continue;
    const fsw = new Float32Array(L);
    let prev = 0;
    let mean = 0;
    let cnt = 0;
    for (let n = 0; n < L; n++) {
      const a = Math.max(0, n - mw);
      const b = Math.min(L, n + mw + 1);
      const v = (csF[b] - csF[a]) / (b - a);
      if (n && isOn(n)) {
        fsw[n] = Math.abs(v - prev);
        mean += fsw[n];
        cnt++;
      } else fsw[n] = -1;
      prev = v;
    }
    mean /= cnt || 1;
    for (let n = 0; n < L; n++) if (fsw[n] < 0) fsw[n] = mean;
    const pf = powerSpectrum(fsw, nb);
    lines.push({ ...strongestLine(pf, fsb / nb, 3, hiB), spec: pf, hi: hiB });
  }
  const bb = lines.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  // liever de grondtoon: een lijn op 1/2 … 1/6 die ook duidelijk is
  if (bb.ratio > 8)
    for (const div of [6, 5, 4, 3, 2]) {
      const f0 = bb.hz / div;
      if (f0 < 3) continue;
      const sub = strongestLine(bb.spec, fsb / nb, f0 * 0.97, f0 * 1.03);
      if (sub.ratio > 8 && sub.ratio > bb.ratio * 0.15) {
        bb.hz = sub.hz;
        break;
      }
    }
  // FSK met een duidelijke kam: de symboolsnelheid is meestal gelijk aan (of de helft van) de toonafstand
  if (bb.ratio > 8 && combStrength > 0.4 && spacingHz > 3 && bb.hz > 1.5 * spacingHz && envCv < 0.25 && simul < 5)
    for (const c of [spacingHz, spacingHz / 2]) {
      for (const ln of lines) {
        if (c > ln.hi) continue;
        const sub = strongestLine(ln.spec, fsb / nb, c * 0.95, c * 1.05);
        if (sub.ratio > 8) {
          bb.hz = sub.hz;
          break;
        }
      }
      if (bb.hz <= 1.5 * spacingHz) break;
    }
  const baud = bb.ratio > 8 ? bb.hz : 0;
  // aan/uit-keying (Feld Hell, CW): lijn in de ruwe omhullende
  let keyBaud = 0;
  if (duty < 0.85) {
    const kl = strongestLine(powerSpectrum(env2raw, nb), fsb / nb, 20, Math.min(400, fsb / 2.2));
    keyBaud = kl.ratio > 8 ? kl.hz : 0;
    const ksp = powerSpectrum(env2raw, nb);
    for (const div of [4, 3, 2]) {
      const sub = keyBaud / div >= 20 ? strongestLine(ksp, fsb / nb, (keyBaud / div) * 0.97, (keyBaud / div) * 1.03) : { hz: 0, ratio: 0 };
      if (sub.ratio > 8 && sub.ratio > kl.ratio * 0.15) {
        keyBaud = sub.hz;
        break;
      }
    }
  }
  const baudStrength = clamp01((bb.ratio - 6) / 30);

  // FSK/MFSK: per symbool de sterkste frequentie → histogram → de gebruikte tonen
  if (baud > 2 && envCv < 0.2) {
    const Ls = Math.max(16, Math.floor(fs / baud));
    const Nf = Math.min(16384, Math.max(pow2(Ls), pow2((fs * 5) / baud)));
    const fb = fs / Nf;
    const hist = new Float32Array(Nf / 2);
    const wh = hann(Ls);
    const fr = new Float32Array(Nf);
    const fim = new Float32Array(Nf);
    const ka = Math.max(1, Math.floor(lowHz / fb));
    const kz = Math.min(Nf / 2 - 2, Math.ceil(highHz / fb));
    let cnt = 0;
    const picks: { k: number; e: number; c: number }[] = [];
    for (let st = 0; st + Ls <= x.length && cnt < 4000; st += Math.max(1, Ls >> 1)) {
      fr.fill(0);
      fim.fill(0);
      for (let i = 0; i < Ls; i++) fr[i] = x[st + i] * wh[i];
      fftInPlace(fr, fim);
      let km = ka;
      let vm = 0;
      let tot = 0;
      for (let k = ka; k <= kz; k++) {
        const v = fr[k] * fr[k] + fim[k] * fim[k];
        tot += v;
        if (v > vm) {
          vm = v;
          km = k;
        }
      }
      if (tot <= 0) continue;
      picks.push({ k: km, e: tot, c: vm / tot });
      cnt++;
    }
    // pauzes (bursts) niet meetellen
    const eMin = percentile(picks.map((p) => p.e), 0.9) * 0.15;
    const cMin = percentile(picks.map((p) => p.c), 0.4);
    for (const p of picks) if (p.e > eMin && p.c >= cMin) hist[p.k]++;
    const hs = Float32Array.from(hist, (v, k) => v + 0.6 * ((hist[k - 1] ?? 0) + (hist[k + 1] ?? 0)) + 0.3 * ((hist[k - 2] ?? 0) + (hist[k + 2] ?? 0)));
    let hm = 0;
    for (const v of hs) hm = Math.max(hm, v);
    const sep = Math.max(2, Math.round((0.6 * baud) / fb));
    const ft: number[] = [];
    for (let k = ka; k <= kz; k++) {
      const v = hs[k];
      if (v < hm * 0.2 || v < 3) continue;
      let isMax = true;
      for (let j = 1; j <= sep && isMax; j++) if ((hs[k - j] ?? 0) > v || ((hs[k + j] ?? 0) >= v && j > 0 && (hs[k + j] ?? 0) > v)) isMax = false;
      if (isMax && (!ft.length || k * fb - ft[ft.length - 1] > sep * fb)) ft.push(k * fb);
    }
    if (ft.length >= 2) {
      tones = ft;
      const md = toneSpacing(ft);
      if (!spacingHz || ((combStrength < 0.5 || ft.length >= 4) && Math.abs(spacingHz - md) > 0.15 * md)) spacingHz = md;
    }
  }

  // PSK-orde: lijn in u^k (u = z/|z|)
  const pskLine = (k: number) => {
    const n = Math.min(pow2(L), 1 << 16);
    const r2 = new Float32Array(n);
    const i2 = new Float32Array(n);
    let cnt = 0;
    for (let j = 0; j < Math.min(L, n); j++) {
      if (amp[j] <= aThr) continue;
      const a = Math.atan2(zi[j], zr[j]) * k;
      r2[j] = Math.cos(a);
      i2[j] = Math.sin(a);
      cnt++;
    }
    if (!cnt) return 0;
    fftInPlace(r2, i2);
    // alleen rond 0 Hz (k × de afwijking van het midden); MSK/FSK geeft lijnen verder weg
    const lim = Math.ceil((k * Math.max(5, widthHz * 0.02)) / (fsb / n));
    let mx = 0;
    for (let j = -lim; j <= lim; j++) {
      const q = (j + n) % n;
      mx = Math.max(mx, r2[q] * r2[q] + i2[q] * i2[q]);
    }
    return clamp01(Math.sqrt(mx) / cnt);
  };
  const psk2 = pskLine(2);
  const psk4 = pskLine(4);
  const psk8 = pskLine(8);

  const fon0 = Array.from(fis).filter((_, i) => amp[i] > aThr);
  const fiCenter = fon0.filter((v) => Math.abs(v - hz) < widthHz * 0.1).length / (fon0.length || 1);
  // twee tonen: elke toon verfijnen tot de top van het histogram van de momentane frequentie
  // (ruis trekt gemiddelden naar het midden, de top blijft staan)
  if (tones.length === 2 && envCv < 0.35) {
    const sh = tones[1] - tones[0];
    const bw = Math.max(2, sh / 40);
    const lo = tones[0] - sh / 2;
    const nbins = Math.ceil((2 * sh) / bw);
    const hst = new Float32Array(nbins);
    for (let n = 0; n < L; n++) if (amp[n] > aThr) {
      const b = Math.floor((fis[n] - lo) / bw);
      if (b >= 0 && b < nbins) hst[b] += amp[n] * amp[n];
    }
    const sm = Float32Array.from(hst, (v, i) => v + 0.7 * ((hst[i - 1] ?? 0) + (hst[i + 1] ?? 0)) + 0.4 * ((hst[i - 2] ?? 0) + (hst[i + 2] ?? 0)));
    const mid = Math.round(nbins / 2);
    let b1 = 0;
    let b2 = mid;
    for (let i = 0; i < mid; i++) if (sm[i] > sm[b1]) b1 = i;
    for (let i = mid; i < nbins; i++) if (sm[i] > sm[b2]) b2 = i;
    const t1 = lo + (b1 + 0.5) * bw;
    const t2 = lo + (b2 + 0.5) * bw;
    if (t2 - t1 > sh * 0.8 && t2 - t1 < sh * 1.4) tones = [t1, t2];
  }
  // twee-toons-FSK: shift uit de tonen of uit de momentane frequentie
  let shiftHz = 0;
  if (tones.length === 2) shiftHz = tones[1] - tones[0];
  else if (envCv < 0.35) {
    const fon = Array.from(fi).filter((_, i) => amp[i] > aThr);
    const lo = percentile(fon, 0.15);
    const hi = percentile(fon, 0.85);
    if (hi - lo > 40) shiftHz = hi - lo;
  }

  // herhaling van de omhullende: snel (radar, 4…250 Hz) en traag (bursts, 0,2…2 s)
  const envDec = Math.max(1, Math.round(fsb / 1000)); // ≈ 1 kHz
  const e1 = new Float32Array(Math.floor(L / envDec));
  for (let i = 0; i < e1.length; i++) {
    let s = 0;
    for (let j = 0; j < envDec; j++) s += env2raw[i * envDec + j];
    e1[i] = s / envDec;
  }
  const er = fsb / envDec;
  const fast = periodicity(e1, Math.floor(er / 250), Math.ceil(er / 4));
  const repHz = fast.lag ? er / fast.lag : 0;
  const slow = periodicity(e1, Math.floor(er * 0.2), Math.ceil(er * 2.2));
  const burstS = slow.lag ? slow.lag / er : 0;

  // veeg: helling van de momentane frequentie over ≈ 1 ms
  let sweepHzS = 0;
  {
    const m = Math.max(1, Math.round(fsb * 0.001));
    const sl: number[] = [];
    for (let n = 0; n + m < L; n += m) if (amp[n] > aThr && amp[n + m] > aThr) sl.push((fis[n + m] - fis[n]) / (m / fsb));
    if (sl.length > 100 && widthHz > 800) {
      const med = median(sl);
      const same = sl.filter((v) => Math.sign(v) === Math.sign(med) && Math.abs(v) > 0.3 * Math.abs(med)).length / sl.length;
      if (same > 0.75 && Math.abs(med) > 1000) sweepHzS = med;
    }
  }

  // FM-beeld (SSTV/fax): eigen demodulatie van 1050…2450 Hz, constante omhullende,
  // frequentie verspreid over 1500…2300 Hz en regels die zich herhalen
  let fmBand = false;
  let inBand = 0;
  let syncFrac = 0;
  let linePeriodS = 0;
  if (hz > 1350 && hz < 2350 && widthHz < 1800 && duty > 0.85) {
    const fc = 1750;
    const Df = Math.max(1, Math.floor(fs / 4500));
    const fsf = fs / Df;
    const tf = 8 * Df + 1;
    const hf = lowpass(tf, 720 / fs);
    const Lf = Math.floor((x.length - tf) / Df);
    const ar = new Float32Array(Lf);
    const ai = new Float32Array(Lf);
    const wf = (2 * Math.PI * fc) / fs;
    for (let n = 0; n < Lf; n++) {
      let sr = 0;
      let si = 0;
      const base = n * Df;
      for (let j = 0; j < tf; j++) {
        const v = x[base + j] * hf[j];
        sr += v * Math.cos(wf * (base + j));
        si -= v * Math.sin(wf * (base + j));
      }
      ar[n] = sr;
      ai[n] = si;
    }
    const af = Float32Array.from(ar, (r, i) => Math.hypot(r, ai[i]));
    const at = percentile(af, 0.99) * 0.3;
    let on2 = 0;
    let m2 = 0;
    for (const a of af) if (a > at) {
      on2++;
      m2 += a;
    }
    m2 /= on2 || 1;
    let v2 = 0;
    for (const a of af) if (a > at) v2 += (a - m2) * (a - m2);
    const cv2 = Math.sqrt(v2 / (on2 || 1)) / (m2 || 1);
    const ff = new Float32Array(Lf);
    for (let n = 1; n < Lf; n++) ff[n] = fc + (Math.atan2(ai[n] * ar[n - 1] - ar[n] * ai[n - 1], ar[n] * ar[n - 1] + ai[n] * ai[n - 1]) * fsf) / (2 * Math.PI);
    // ≈ 1 ms gladstrijken
    const m = Math.max(1, Math.round(fsf * 0.0005));
    const cf = new Float64Array(Lf + 1);
    for (let n = 0; n < Lf; n++) cf[n + 1] = cf[n] + ff[n];
    const fsm = new Float32Array(Lf);
    for (let n = 0; n < Lf; n++) {
      const a = Math.max(0, n - m);
      const b = Math.min(Lf, n + m + 1);
      fsm[n] = (cf[b] - cf[a]) / (b - a);
    }
    const on = Array.from(fsm).filter((_, i) => af[i] > at);
    inBand = on.filter((f) => f > 1050 && f < 2450).length / (on.length || 1);
    const spread = percentile(on, 0.9) - percentile(on, 0.1);
    const sync = Float32Array.from(fsm, (f, i) => (af[i] > at && f < 1350 ? 1 : 0));
    syncFrac = sync.reduce((a, b) => a + b, 0) / (Lf || 1);
    const sd = Math.max(1, Math.round(fsf / 500));
    const src = syncFrac > 0.004 ? sync : fsm;
    const s1 = new Float32Array(Math.floor(Lf / sd));
    for (let i = 0; i < s1.length; i++) {
      let acc = 0;
      for (let j = 0; j < sd; j++) acc += src[i * sd + j];
      s1[i] = acc / sd;
    }
    const p = periodicity(s1, Math.floor((fsf / sd) * 0.12), Math.ceil((fsf / sd) * 1.2));
    const lp = p.strength > 0.25 ? p.lag / (fsf / sd) : 0;
    const discrete = !(syncFrac > 0.004 && p.strength > 0.4) && spacingHz >= 5 && combStrength > 0.5 && tones.length >= 4;
    if (cv2 < 0.35 && inBand > 0.8 && spread > (syncFrac > 0.004 ? 150 : 300) && lp > 0 && !discrete) {
      fmBand = true;
      linePeriodS = lp;
    }
  }

  // frameperiode bij 2400 Bd (STANAG 4285: 256 symbolen, MIL-STD-188-110A: 48, STANAG 4539/110B: 287)
  let frameSymbols = 0;
  if (baud && near(baud, 2400, 0.03)) {
    const cz = (lag: number) => {
      let sr = 0;
      let si = 0;
      let e = 0;
      for (let n = 0; n + lag < L; n++) {
        sr += zr[n] * zr[n + lag] + zi[n] * zi[n + lag];
        si += zi[n] * zr[n + lag] - zr[n] * zi[n + lag];
        e += zr[n] * zr[n] + zi[n] * zi[n];
      }
      return Math.hypot(sr, si) / (e || 1);
    };
    const spb = fsb / baud;
    const base = (cz(Math.round(199 * spb)) + cz(Math.round(311 * spb)) + cz(Math.round(97 * spb))) / 3;
    let bestV = base + 0.05;
    for (const fsym of [256, 48, 287]) {
      const v = cz(Math.round(fsym * spb));
      if (v > bestV) {
        bestV = v;
        frameSymbols = fsym;
      }
    }
  }

  return {
    hz, lowHz, highHz, widthHz, snrDb, onFrac, envCv, duty, tones, spacingHz, combStrength, simul,
    baud, baudStrength, keyBaud, psk2, psk4, psk8, fiCenter, shiftHz,
    repHz, repStrength: fast.strength, burstS, burstStrength: slow.strength,
    sweepHzS, fmBand, fmInBand: inBand, syncFrac, linePeriodS, frameSymbols,
    pulseRepHz, pulseStrength: pp.strength, pulseDuty, pulseWidthHz,
  };
}

// ── tabel ────────────────────────────────────────────────────────────────

const SSTV_LINES: [string, number][] = [
  ["Martin M1", 0.4464], ["Martin M2", 0.2268], ["Scottie S1", 0.4282], ["Scottie S2", 0.2777], ["Scottie DX", 1.0503],
  ["Robot 36", 0.15], ["Robot 72", 0.3], ["PD 50", 0.3882], ["PD 90", 0.703], ["PD 120", 0.5085], ["PD 180", 0.7542],
];

const fmt = (v: number, d = 0) => v.toFixed(d).replace(".", ",");

/** Kandidaten bij de gemeten kenmerken, beste eerst. */
export function classifyFeatures(f: SigFeatures): SigCandidate[] {
  const out: SigCandidate[] = [];
  const add = (c: SigCandidate) => c.confidence > 0.25 && out.push(c);
  const W = f.widthHz;
  const M = f.tones.length;
  const baudOk = f.baudStrength > 0.05 && f.baud > 0;
  // één draaggolf met fasemodulatie: omhullende zakt bij faseovergangen, breedte ≈ 1…2,5 × baud
  // (FSK met een kam van tonen en één toon tegelijk telt niet mee)
  const pskMax = Math.max(f.psk2, f.psk4, f.psk8);
  const fskLike = M >= 2 && f.spacingHz > 0 && f.simul < 5 && (f.combStrength > 0.3 || f.envCv < 0.12) && pskMax < 0.5;
  const single = baudOk && (f.envCv > 0.1 || pskMax > 0.3) && f.duty > 0.7 && W < f.baud * 4 + 50 && !fskLike && f.sweepHzS === 0;
  const bpsk = single && f.psk2 > 0.5;
  const qpsk = single && !bpsk && f.psk4 > 0.3 && f.psk2 < 0.35;
  const psk8 = single && !bpsk && !qpsk && f.psk8 > 0.25 && f.psk4 < 0.3;
  const order = bpsk ? "BPSK" : qpsk ? "QPSK" : psk8 ? "8PSK" : "PSK";
  const fsk2 = (M === 2 || (f.shiftHz > 0 && M <= 3 && f.fiCenter < 0.15)) && f.envCv < 0.4;
  const pulsed = f.pulseWidthHz > 0 && f.pulseStrength > 0.3 && f.pulseDuty < 0.4 && f.pulseRepHz >= 4 && f.pulseRepHz <= 250;

  // ── radar en veeg ──
  if (f.sweepHzS !== 0 && Math.abs(f.sweepHzS) > 2000) {
    const kHzS = Math.abs(f.sweepHzS) / 1000;
    add({
      name: kHzS < 400 ? T("Chirp-sounder / ionosonde") : T("OTH-radar (FMCW-veeg)"),
      family: "radar",
      confidence: 0.55 + 0.3 * clamp01((W - 1500) / 4000),
      detail: (f.sweepHzS > 0 ? T("veegt {0} kHz/s omhoog", fmt(kHzS)) : T("veegt {0} kHz/s omlaag", fmt(kHzS))) + (f.combStrength > 0.5 && f.spacingHz > 1 ? T(", {0} vegen/s", fmt(f.spacingHz, 1)) : ""),
    });
  }
  if (pulsed && f.pulseWidthHz > 1000) {
    add({
      name: T("Radar (gepulst / OTH)"),
      family: "radar",
      confidence: 0.45 + 0.45 * clamp01((f.pulseStrength - 0.3) / 0.4),
      detail: T("pulsen van {0} kHz breed, {1} per seconde", fmt(f.pulseWidthHz / 1000, 1), fmt(f.pulseRepHz, 1)) + (f.pulseWidthHz >= 7000 ? T(", breder dan het analysevenster") : ""),
    });
  }

  // ── FM-beeld: SSTV of fax ──
  if (f.fmBand) {
    if (f.syncFrac > 0.004 && f.linePeriodS > 0) {
      const best = SSTV_LINES.reduce((a, b) => (Math.abs(b[1] - f.linePeriodS) < Math.abs(a[1] - f.linePeriodS) ? b : a));
      const err = Math.abs(best[1] - f.linePeriodS) / best[1];
      add({
        name: `SSTV${err < 0.03 ? ` (${best[0]})` : ""}`,
        family: "amateur",
        confidence: 0.7 + 0.25 * clamp01(1 - err * 10),
        detail: T("FM-beeld 1500–2300 Hz met sync op 1200 Hz, regel {0} ms", fmt(f.linePeriodS * 1000)),
        decoder: "sstv",
      });
    } else {
      const lpm = f.linePeriodS ? 60 / f.linePeriodS : 0;
      const std = [60, 90, 120, 240].find((v) => lpm && near(lpm, v, 0.04));
      add({
        name: T("Weerkaart (HF-FAX)"),
        family: "utility",
        confidence: std ? 0.8 : 0.5,
        detail: T("FM 1500–2300 Hz zonder SSTV-sync") + (std ? T(", {0} regels/min", std) : ""),
      });
    }
  }

  // ── multitone / OFDM (veel tonen tegelijk) ──
  if (f.simul >= 6 && f.onFrac > 0.9 && (f.combStrength > 0.12 || f.simul >= 15) && f.envCv > 0.2 && !single && f.sweepHzS === 0 && !pulsed) {
    const sp = f.spacingHz;
    if (near(sp, 110, 0.06) && W < 3500)
      add({ name: "Link-11 (CLEW)", family: "militair", confidence: 0.75, detail: T("{0} tonen tegelijk, afstand {1} Hz (16 tonen, 75 Bd)", fmt(f.simul), fmt(sp)) });
    else if (near(sp, 56.25, 0.06) && W < 3500)
      add({ name: T("MIL-STD-188-110A 39-toons / STANAG 4197"), family: "militair", confidence: 0.7, detail: T("{0} tonen tegelijk, afstand {1} Hz", fmt(f.simul), fmt(sp, 1)) });
    else if (W >= 7000)
      add({ name: T("DRM (digitale omroep)"), family: "omroep", confidence: 0.6, detail: T("OFDM, {0} kHz breed", fmt(W / 1000, 1)) });
    else
      add({ name: "OFDM / multitone", family: "onbekend", confidence: 0.45, detail: T("{0} tonen tegelijk, {1} Hz breed", fmt(f.simul), fmt(W)) + (sp ? T(", afstand {0} Hz", fmt(sp)) : "") });
  }

  // ── PSK op één draaggolf ──
  if (single && !pulsed) {
    const b = f.baud;
    if (near(b, 2400, 0.03) && near(f.hz, 1800, 0.1)) {
      if (f.frameSymbols === 256)
        add({ name: "STANAG 4285", family: "militair", confidence: 0.85, detail: T("{0} 2400 Bd op 1800 Hz, frame 256 symbolen (106,7 ms)", order) });
      else if (f.frameSymbols === 48)
        add({ name: T("MIL-STD-188-110A (serieel)"), family: "militair", confidence: 0.75, detail: T("{0} 2400 Bd op 1800 Hz, frame {1} symbolen", order, 48) });
      else if (f.frameSymbols === 287)
        add({ name: "STANAG 4539 / MIL-STD-188-110B", family: "militair", confidence: 0.75, detail: T("{0} 2400 Bd op 1800 Hz, frame {1} symbolen", order, 287) });
      else
        add({ name: "STANAG 4285 / MIL-STD-188-110A/B", family: "militair", confidence: 0.6, detail: T("{0} 2400 Bd op 1800 Hz (frame niet herkend)", order) });
    } else if (near(b, 1800, 0.03))
      add({ name: T("HFDL (vliegtuigen)"), family: "utility", confidence: near(f.hz, 1440, 0.12) ? 0.8 : 0.55, detail: T("{0} {1} Bd, {2} Hz breed", order, 1800, fmt(W)) });
    else if (near(b, 31.25, 0.05))
      add({ name: qpsk ? "QPSK31" : "PSK31", family: "amateur", confidence: bpsk || qpsk ? 0.85 : 0.6, detail: T("{0} {1} Bd", order, "31,25"), decoder: "psk" });
    else if (near(b, 62.5, 0.05))
      add({ name: qpsk ? "QPSK63" : "PSK63", family: "amateur", confidence: bpsk || qpsk ? 0.85 : 0.6, detail: T("{0} {1} Bd", order, "62,5"), decoder: "psk" });
    else if (near(b, 125, 0.05))
      add({ name: qpsk ? "QPSK125" : "PSK125", family: "amateur", confidence: bpsk || qpsk ? 0.85 : 0.6, detail: T("{0} {1} Bd", order, 125), decoder: "psk" });
    else
      add({ name: `${order} ${fmt(b)} Bd`, family: "onbekend", confidence: 0.45, detail: T("één draaggolf op {0} Hz, {1} Hz breed", fmt(f.hz), fmt(W)) });
  }

  // ── twee-toons-FSK ──
  if (fsk2 && f.shiftHz > 30 && !f.fmBand) {
    const s = f.shiftHz;
    const b = baudOk ? f.baud : 0;
    const bursty = f.burstStrength > 0.35;
    if (bursty && near(f.burstS, 1.25, 0.08) && s > 150 && s < 240 && b && (near(b, 100, 0.06) || near(b, 200, 0.06)))
      add({ name: "Pactor-I", family: "amateur", confidence: 0.75, detail: T("FSK 200 Hz, {0} Bd, ARQ-cyclus 1,25 s", fmt(b)) });
    else if (bursty && near(f.burstS, 0.45, 0.1) && near(s, 170, 0.15) && b && near(b, 100, 0.06))
      add({ name: "SITOR-A / AMTOR ARQ", family: "utility", confidence: 0.75, detail: T("FSK 170 Hz, 100 Bd, bursts om de 450 ms") });
    else if (near(s, 170, 0.12) && b && near(b, 100, 0.06))
      add({ name: "NAVTEX / SITOR-B", family: "utility", confidence: bursty ? 0.5 : 0.75, detail: T("FSK 170 Hz, 100 Bd, doorlopend") });
    else if (near(s, 122.5, 0.1) && (!b || b > 40))
      add({ name: "FSK Hell 245", family: "amateur", confidence: 0.7, detail: "FSK 122,5 Hz, 245 Bd", decoder: "hell" });
    else if (b && [45.45, 50, 75].some((v) => near(b, v, 0.05)) && [170, 425, 450, 850].some((v) => near(s, v, 0.1)))
      add({ name: `RTTY ${[170, 425, 450, 850].find((v) => near(s, v, 0.1))} Hz · ${fmt(b, b < 46 ? 2 : 0)} Bd`, family: near(s, 170, 0.1) && near(b, 45.45, 0.05) ? "amateur" : "utility", confidence: 0.8, detail: T("FSK {0} Hz shift", Math.round(s)), decoder: "rtty" });
    else if (!(f.fmBand))
      add({ name: `FSK ${Math.round(s)} Hz${b ? ` · ${fmt(b)} Bd` : ""}`, family: "onbekend", confidence: 0.4, detail: T("twee tonen") });
  }

  // ── MFSK (meerdere tonen na elkaar) ──
  if (M >= 4 && f.simul < 5 && !f.fmBand && !single && f.envCv < 0.3) {
    const sp = f.spacingHz;
    const span = f.tones[M - 1] - f.tones[0];
    if (M >= 6 && M <= 9 && near(sp, 250, 0.08) && f.tones[0] > 650 && f.tones[M - 1] < 2600)
      add({ name: "ALE (MIL-STD-188-141)", family: "militair", confidence: 0.85, detail: T("8-FSK 750–2500 Hz, 250 Hz afstand, 125 Bd") });
    else {
      // Olivia/Contestia: M tonen in bandbreedte BW, afstand = BW/M; MFSK16/32; DominoEX/THOR (~18 tonen)
      const bw = Math.round(span + sp);
      const tonesEst = Math.round(bw / (sp || 1));
      const oliviaBw = [125, 250, 500, 1000, 2000].find((v) => near(bw, v, 0.15));
      const oliviaM = [4, 8, 16, 32, 64].find((v) => Math.abs(v - tonesEst) <= Math.max(1, v * 0.15));
      if (near(sp, 6.25, 0.1) && tonesEst >= 7 && tonesEst <= 9)
        add({ name: "FT8", family: "amateur", confidence: 0.8, detail: T("{0}-FSK, {1} Hz afstand", 8, "6,25"), decoder: "ft8" });
      else if (near(sp, 20.83, 0.08) && tonesEst >= 4 && tonesEst <= 5)
        add({ name: "FT4", family: "amateur", confidence: 0.75, detail: T("{0}-FSK, {1} Hz afstand", 4, "20,8"), decoder: "ft8" });
      else if (near(sp, 2.69, 0.12) && tonesEst >= 40)
        add({ name: "JT65", family: "amateur", confidence: 0.65, detail: T("{0} tonen, {1} Hz afstand", tonesEst, "2,7") });
      else if (near(sp, 15.625, 0.12) && tonesEst >= 13 && tonesEst <= 19)
        add({ name: "MFSK16 / THOR16 / Olivia 16/250", family: "amateur", confidence: 0.6, detail: T("{0} tonen, {1} Hz afstand", tonesEst, fmt(sp, 1)) });
      else if (near(sp, 31.25, 0.1) && tonesEst >= 14 && tonesEst <= 34)
        add({ name: "MFSK32 / Olivia 32/1000", family: "amateur", confidence: 0.55, detail: T("{0} tonen, {1} Hz afstand", tonesEst, fmt(sp, 1)) });
      else if (near(sp, 10.77, 0.12) && tonesEst >= 15 && tonesEst <= 20)
        add({ name: "DominoEX 11", family: "amateur", confidence: 0.6, detail: T("{0} tonen, {1} Hz afstand", tonesEst, fmt(sp, 1)) });
      else if (oliviaBw && oliviaM)
        add({ name: `Olivia / Contestia ${oliviaM}/${oliviaBw}`, family: "amateur", confidence: 0.65, detail: T("{0} tonen in {1} Hz", tonesEst, bw) });
      else
        add({ name: `${tonesEst}-FSK`, family: "onbekend", confidence: 0.4, detail: T("{0} tonen gezien, {1} Hz afstand, {2} Hz breed", M, fmt(sp, 1), fmt(bw)) });
    }
  }

  // ── AM-gekeyde signalen: Feld Hell, secondepulsen ──
  if (f.duty < 0.8 && M <= 2 && !f.fmBand && f.simul < 4 && !pulsed) {
    if (W > 120 && W < 700 && [f.baud, f.keyBaud].some((v) => v && (near(v, 122.5, 0.06) || near(v, 245, 0.06))))
      add({ name: "Feld Hell", family: "amateur", confidence: 0.7, detail: T("aan/uit gekeyd, 122,5 punten/s"), decoder: "hell" });
    if (f.burstStrength > 0.4 && near(f.burstS, 1, 0.03) && f.onFrac < 0.6)
      add({ name: T("Tijdsein (secondepulsen)"), family: "utility", confidence: 0.7, detail: T("korte pulsen, elke seconde") });
  }

  // niets herkend: in woorden wat er gemeten is
  if (!out.length) {
    const parts = [T("{0} Hz breed", fmt(W))];
    if (f.baud) parts.push(T("{0} Bd", fmt(f.baud)));
    if (M >= 2) parts.push(T("{0} tonen", M));
    if (f.envCv < 0.3) parts.push(T("constante omhullende"));
    else if (f.envCv > 0.7) parts.push(T("sterk wisselende omhullende"));
    if (f.burstStrength > 0.4) parts.push(T("herhaalt elke {0} s", fmt(f.burstS, 2)));
    out.push({ name: T("Onbekend signaal"), family: "onbekend", confidence: 0.3, detail: parts.join(", ") });
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

/** Herkenning op een stuk audio. */
export function identify(x: Float32Array, fs: number, opts: { focusHz?: number; band?: [number, number] } = {}): SigIdResult {
  const f = measure(x, fs, opts);
  return { features: f, candidates: f ? classifyFeatures(f) : [] };
}

/** Audio terugbrengen naar 12 kHz (gewoon) of 24 kHz (breedband) met een eenvoudig filter. */
export function resampleFor(x: Float32Array, rate: number, wide: boolean): { data: Float32Array; rate: number } {
  const target = wide ? 24000 : 12000;
  const D = Math.max(1, Math.round(rate / target));
  if (D === 1) return { data: x, rate };
  const h = lowpass(8 * D + 1, 0.45 / D);
  const n = Math.floor((x.length - h.length) / D);
  const out = new Float32Array(Math.max(0, n));
  for (let i = 0; i < n; i++) {
    let s = 0;
    const b = i * D;
    for (let j = 0; j < h.length; j++) s += x[b + j] * h[j];
    out[i] = s;
  }
  return { data: out, rate: rate / D };
}

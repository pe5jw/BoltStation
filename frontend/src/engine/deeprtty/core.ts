// DeepRTTY: neurale RTTY-decoder (45,45 Bd, 170 Hz shift). Spectrogram,
// normalisatie, CTC-tokens, het samenvoegen van overlappende vensters en de
// ITA2-decodering zijn overgenomen uit het Node.js-voorbeeld van e04/DeepRTTY
// (examples/nodejs/rtty_stream.mjs).
//
//   Copyright (c) 2026 e04 — MIT License (zie LICENSE-DeepRTTY.txt hiernaast).
//
// Aangepast voor BoltStation: stap voor stap (één venster per `step`, zodat de
// worker tussendoor audio kan blijven aannemen), een buffer die oude audio
// weggooit, en zonder Node- of ONNX-afhankelijkheden: `run` krijgt het
// spectrogram en geeft de log-kansen terug, zodat dit bestand ook zonder ONNX te
// testen is.

export interface DeepRttyMeta {
  chars: string[];
  blank_index: number;
  sample_rate: number;
  window_seconds: number;
  fft_length: number;
  win_length: number;
  hop_length: number;
  output_hop_length: number;
  spectrogram_min_freq_hz: number;
  spectrogram_max_freq_hz: number;
  spectrogram_frequency_bins: number;
  normalization: string;
  noise_level_quantile: number;
  silent_frame_reference_quantile: number;
  silent_frame_relative_level: number;
  noise_level_rayleigh_factor: number;
  noise_level_min_relative_to_peak: number;
  noise_level_min: number;
  rtty_center_hz: number;
  rtty_baud: number;
  rtty_shift_hz: number;
  onnx_input_name: string;
  onnx_output_name: string;
}

/** Spectrogram [frames × bins] → log-kansen [frames' × classes]. */
export type RunModel = (spec: Float32Array, frames: number, bins: number) => Promise<{ data: Float32Array; frames: number; classes: number }>;

export interface Token {
  sample: number;
  code: number;
  score: number;
}

const LETTERS: Record<number, string> = { 1: "E", 3: "A", 5: "S", 6: "I", 7: "U", 9: "D", 10: "R", 11: "J", 12: "N", 13: "F", 14: "C", 15: "K", 16: "T", 17: "Z", 18: "L", 19: "W", 20: "H", 21: "Y", 22: "P", 23: "Q", 24: "O", 25: "B", 26: "G", 28: "M", 29: "X", 30: "V" };
const FIGURES: Record<number, string> = { 1: "3", 3: "-", 6: "8", 7: "7", 9: "$", 10: "4", 11: "'", 12: ",", 13: "!", 14: ":", 15: "(", 16: "5", 17: '"', 18: ")", 19: "2", 20: "#", 21: "6", 22: "0", 23: "1", 24: "9", 25: "?", 26: "&", 28: ".", 29: "/", 30: ";" };
const BOTH: Record<number, string> = { 2: "\n", 4: " ", 8: "\r" };

/** ITA2 met LTRS/FIGS-toestand over aanroepen heen (unshift-on-space aan). */
export class Ita2 {
  figures = false;
  decode(code: number): string {
    if (code === 31) this.figures = false;
    else if (code === 27) this.figures = true;
    else if (code === 0) return "";
    else if (BOTH[code] !== undefined) {
      if (code === 4) this.figures = false;
      return BOTH[code];
    } else return (this.figures ? FIGURES : LETTERS)[code] ?? "";
    return "";
  }
}

const twiddleCache = new Map<string, { cos: Float64Array; sin: Float64Array }>();
function twiddles(nfft: number, first: number, stop: number) {
  const key = `${nfft}:${first}:${stop}`;
  let t = twiddleCache.get(key);
  if (!t) {
    const cos = new Float64Array((stop - first) * nfft);
    const sin = new Float64Array((stop - first) * nfft);
    for (let bin = first; bin < stop; bin += 1)
      for (let n = 0; n < nfft; n += 1) {
        const angle = (-2 * Math.PI * bin * n) / nfft;
        cos[(bin - first) * nfft + n] = Math.cos(angle);
        sin[(bin - first) * nfft + n] = Math.sin(angle);
      }
    t = { cos, sin };
    twiddleCache.set(key, t);
  }
  return t;
}

const numSort = (a: number, b: number) => a - b;

/** Genormaliseerd spectrogram van één venster (audio op 3200 Hz, signaal rond 800 Hz). */
export function spectrogram(audio: Float32Array, m: DeepRttyMeta) {
  const nfft = m.fft_length;
  const hop = m.hop_length;
  const binHz = m.sample_rate / nfft;
  const first = Math.ceil(m.spectrogram_min_freq_hz / binHz);
  const stop = Math.floor(m.spectrogram_max_freq_hz / binHz) + 1;
  const bins = stop - first;
  const window = new Float64Array(nfft);
  const winOffset = Math.floor((nfft - m.win_length) / 2);
  for (let i = 0; i < m.win_length; i += 1) window[winOffset + i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / m.win_length);
  const { cos, sin } = twiddles(nfft, first, stop);
  // reflectie-opvulling (center=True)
  const pad = Math.floor(nfft / 2);
  const padded = new Float32Array(audio.length + 2 * pad);
  padded.set(audio, pad);
  for (let i = 0; i < pad; i += 1) {
    padded[i] = audio[pad - i];
    padded[pad + audio.length + i] = audio[audio.length - 2 - i];
  }
  const frames = 1 + Math.floor((padded.length - nfft) / hop);
  const mag = new Float32Array(frames * bins);
  const values = new Float64Array(nfft);
  // alleen het deel onder het venster telt (de rest is nul)
  const n0 = winOffset;
  const n1 = winOffset + m.win_length;
  for (let f = 0; f < frames; f += 1) {
    for (let n = n0; n < n1; n += 1) values[n] = padded[f * hop + n] * window[n];
    for (let b = 0; b < bins; b += 1) {
      let re = 0;
      let im = 0;
      for (let n = n0, k = b * nfft + n0; n < n1; n += 1, k += 1) {
        re += values[n] * cos[k];
        im += values[n] * sin[k];
      }
      mag[f * bins + b] = Math.hypot(re, im);
    }
  }
  // ruisniveau: kwartiel over de actieve frames
  let noiseValues: Float32Array = mag;
  if (m.normalization === "noise_q25_active_log1p") {
    const frameRank = Math.floor(m.noise_level_quantile * (bins - 1));
    const frameLevels = new Float32Array(frames);
    for (let f = 0; f < frames; f += 1) frameLevels[f] = mag.slice(f * bins, (f + 1) * bins).sort(numSort)[frameRank];
    const levels = frameLevels.slice().sort(numSort);
    const threshold = levels[Math.floor(m.silent_frame_reference_quantile * (frames - 1))] * m.silent_frame_relative_level;
    let active = 0;
    for (const v of frameLevels) if (v >= threshold) active += 1;
    noiseValues = new Float32Array(active * bins);
    for (let f = 0, o = 0; f < frames; f += 1)
      if (frameLevels[f] >= threshold) {
        noiseValues.set(mag.subarray(f * bins, (f + 1) * bins), o);
        o += bins;
      }
  }
  const sorted = noiseValues.slice().sort(numSort);
  const q = sorted.length ? sorted[Math.floor(m.noise_level_quantile * (sorted.length - 1))] : 0;
  let peak = 0;
  for (const v of mag) if (v > peak) peak = v;
  const noise = Math.max(q / m.noise_level_rayleigh_factor, peak * m.noise_level_min_relative_to_peak, m.noise_level_min);
  const data = new Float32Array(mag.length);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.log1p(mag[i] / noise);
  return { data, frames, bins };
}

/** Greedy CTC: per token het midden van de run, de code en de hoogste kans. */
export function ctcTokens(data: Float32Array, frames: number, classes: number, blank: number) {
  const tokens: { frame: number; code: number; score: number }[] = [];
  let runCode = -1;
  let runStart = 0;
  let runPeak = -Infinity;
  const close = (stop: number) => {
    if (runCode >= 0 && runCode !== blank) tokens.push({ frame: (runStart + stop - 1) / 2, code: runCode, score: Math.exp(runPeak) });
  };
  for (let f = 0; f < frames; f += 1) {
    let best = 0;
    let value = -Infinity;
    const base = f * classes;
    for (let c = 0; c < classes; c += 1)
      if (data[base + c] > value) {
        value = data[base + c];
        best = c;
      }
    if (best !== runCode) {
      close(f);
      runCode = best;
      runStart = f;
      runPeak = value;
    } else if (value > runPeak) runPeak = value;
  }
  close(frames);
  return tokens;
}

/** Twee korte tokenreeksen in de tijd tegen elkaar leggen (paren alleen binnen `tol` samples). */
function align(a: Token[], b: Token[], tol: number) {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const gap = 1;
  const cost = new Float64Array((n + 1) * width);
  const move = new Uint8Array((n + 1) * width); // 0 paar, 1 alleen a, 2 alleen b
  for (let i = 1; i <= n; i += 1) {
    cost[i * width] = i * gap;
    move[i * width] = 1;
  }
  for (let j = 1; j <= m; j += 1) {
    cost[j] = j * gap;
    move[j] = 2;
  }
  for (let i = 1; i <= n; i += 1)
    for (let j = 1; j <= m; j += 1) {
      let best = cost[(i - 1) * width + j] + gap;
      let step = 1;
      if (cost[i * width + j - 1] + gap < best) {
        best = cost[i * width + j - 1] + gap;
        step = 2;
      }
      const dt = Math.abs(a[i - 1].sample - b[j - 1].sample);
      if (dt <= tol) {
        const pair = cost[(i - 1) * width + j - 1] + (0.5 * dt) / tol + (a[i - 1].code === b[j - 1].code ? 0 : 0.9);
        if (pair <= best) {
          best = pair;
          step = 0;
        }
      }
      cost[i * width + j] = best;
      move[i * width + j] = step;
    }
  const pairs: [Token | null, Token | null][] = [];
  for (let i = n, j = m; i || j; ) {
    const step = move[i * width + j];
    if (step === 0) {
      pairs.push([a[i - 1], b[j - 1]]);
      i -= 1;
      j -= 1;
    } else if (step === 1) {
      pairs.push([a[i - 1], null]);
      i -= 1;
    } else {
      pairs.push([null, b[j - 1]]);
      j -= 1;
    }
  }
  return pairs.reverse();
}

/**
 * Voegt de tokens van overlappende vensters samen (in volgorde van start). In de
 * betrouwbare overlap wint bij een paar het zekerste venster; een los token
 * blijft alleen in het venster dat die helft van de overlap bezit.
 */
export class OverlapMerger {
  private pending: Token[] = [];
  private pendingReliableEnd = -Infinity;
  private cutoff = -Infinity;
  private windows = 0;
  constructor(
    private edgeGuard: number,
    private tol: number,
  ) {}

  push(windowStart: number, windowLength: number, tokens: Token[]): Token[] {
    const reliableStart = windowStart + (this.windows ? this.edgeGuard : 0);
    tokens = tokens.filter((t) => t.sample >= reliableStart);
    this.windows += 1;
    if (this.windows === 1) {
      this.pending = tokens;
      this.pendingReliableEnd = windowStart + windowLength - this.edgeGuard;
      return [];
    }
    let zoneStart = Math.max(reliableStart, this.cutoff);
    let zoneEnd = this.pendingReliableEnd;
    if (zoneEnd < zoneStart) zoneStart = zoneEnd = (zoneStart + zoneEnd) / 2;
    const middle = (zoneStart + zoneEnd) / 2;
    const inZone = (t: Token) => t.sample >= zoneStart && t.sample <= zoneEnd;
    const committed = this.pending.filter((t) => t.sample < zoneStart);
    const merged: Token[] = [];
    for (const [p, c] of align(this.pending.filter(inZone), tokens.filter(inZone), this.tol)) {
      if (p && c) merged.push(p.score >= c.score ? p : c);
      else if (p && p.sample < middle) merged.push(p);
      else if (c && c.sample >= middle) merged.push(c);
    }
    merged.sort((x, y) => x.sample - y.sample);
    this.cutoff = zoneEnd;
    this.pending = tokens.filter((t) => t.sample > zoneEnd);
    this.pendingReliableEnd = windowStart + windowLength - this.edgeGuard;
    return committed.concat(merged);
  }
}

export interface DeepRttyChar {
  ch: string;
  /** 0…1: kans van het teken volgens het model */
  conf: number;
}

const CHARACTER_BITS = 1 + 5 + 1.5;
/** Om de hoeveel seconden een venster: korter = minder vertraging, meer rekenwerk. */
export const HOP_SECONDS = 1;
const EDGE_GUARD_SECONDS = 0.5;

/**
 * Doorlopende ontvangst: `push` audio (3200 Hz, signaal rond 800 Hz, mark laag),
 * en zolang `ready()` geeft `step()` de tekens die definitief zijn. De tekst loopt
 * ongeveer HOP_SECONDS + 0,5 s achter.
 */
export class DeepRttyStream {
  private window: number;
  private hop: number;
  private merger: OverlapMerger;
  private buffer: Float32Array;
  private fill = 0;
  private bufferStart = 0;
  private nextWindow = 0;
  private ita2 = new Ita2();

  constructor(
    private m: DeepRttyMeta,
    private run: RunModel,
    hopSeconds = HOP_SECONDS,
  ) {
    const rate = m.sample_rate;
    const outHop = m.output_hop_length;
    this.window = Math.round(m.window_seconds * rate);
    // vensterstarts op het raster van de uitgangsframes
    this.hop = Math.max(outHop, Math.round((hopSeconds * rate) / outHop) * outHop);
    const character = (CHARACTER_BITS / m.rtty_baud) * rate;
    this.merger = new OverlapMerger(Math.round(EDGE_GUARD_SECONDS * rate), 0.45 * character);
    this.buffer = new Float32Array(this.window * 2);
  }

  get total() {
    return this.bufferStart + this.fill;
  }

  push(audio: Float32Array) {
    for (let pos = 0; pos < audio.length; ) {
      if (this.fill === this.buffer.length) this.compact();
      const take = Math.min(this.buffer.length - this.fill, audio.length - pos);
      this.buffer.set(audio.subarray(pos, pos + take), this.fill);
      this.fill += take;
      pos += take;
    }
  }

  /** Te veel achterstand (trage pc): vensters overslaan tot de laatste. */
  skipBacklog() {
    const behind = this.total - this.window - this.nextWindow;
    if (behind > 2 * this.hop) this.nextWindow += Math.floor(behind / this.hop) * this.hop;
  }

  ready() {
    return this.nextWindow + this.window <= this.total;
  }

  private compact() {
    const keepFrom = Math.min(this.nextWindow, this.total - this.window);
    const drop = keepFrom - this.bufferStart;
    if (drop <= 0) {
      // buffer vol en niets weg te gooien: vergroten
      const b = new Float32Array(this.buffer.length * 2);
      b.set(this.buffer.subarray(0, this.fill));
      this.buffer = b;
      return;
    }
    this.buffer.copyWithin(0, drop, this.fill);
    this.fill -= drop;
    this.bufferStart = keepFrom;
  }

  async step(): Promise<DeepRttyChar[]> {
    if (!this.ready()) return [];
    const start = this.nextWindow;
    const off = start - this.bufferStart;
    const audio = this.buffer.slice(off, off + this.window);
    this.nextWindow += this.hop;
    const spec = spectrogram(audio, this.m);
    const out = await this.run(spec.data, spec.frames, spec.bins);
    const tokens = ctcTokens(out.data, out.frames, out.classes, this.m.blank_index).map((t) => ({
      sample: start + Math.round(t.frame * this.m.output_hop_length),
      code: t.code,
      score: t.score,
    }));
    const chars: DeepRttyChar[] = [];
    for (const t of this.merger.push(start, this.window, tokens)) {
      const ch = this.ita2.decode(t.code);
      if (ch) chars.push({ ch, conf: t.score });
    }
    return chars;
  }
}

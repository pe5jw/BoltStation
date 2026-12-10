// DeepCW: neurale CW-decoder. Spectrogram, normalisatie, het aan elkaar naaien
// van overlappende vensters en de CTC-decodering zijn overgenomen uit het
// voorbeeld van e04/deepcw-engine (examples/nodejs/decode_morse.mjs).
//
//   Copyright (c) 2026 e04 — MIT License (zie LICENSE-DeepCW.txt hiernaast).
//
// Aangepast voor BoltStation: live (doorlopende audiostroom met absolute
// sample-nummers en een buffer die oude audio weggooit) en zonder Node-afhankelijkheden.
// De inferentie zelf (ONNX) zit buiten deze module: `run` krijgt het spectrogram
// en geeft de logits terug, zodat dit bestand ook zonder ONNX te testen is.

export interface DeepCwMeta {
  chars: string[];
  blank_index: number;
  sample_rate: number;
  fft_length: number;
  win_length: number;
  hop_length: number;
  output_time_stride?: number;
  spectrogram_min_freq_hz: number;
  spectrogram_max_freq_hz: number;
  spectrogram_frequency_bins: number;
  normalization: string;
  noise_level_quantile?: number;
  onnx_input_name: string;
  onnx_output_name: string;
  num_classes: number;
}

/** Spectrogram [frames × bins] → logits [frames' × classes]. */
export type RunModel = (spec: Float32Array, frames: number, bins: number) => Promise<{ data: Float32Array; frames: number }>;

const NOISE_LEVEL_MIN_RELATIVE_TO_PEAK = 1e-3;
const NOISE_LEVEL_MIN = 1e-5;

const MAX_SEGMENT_SECONDS = 12;
export const MIN_PENDING_SECONDS = 2;
export const STEP_SECONDS = 1;
const STITCH_LEFT_CONTEXT_SECONDS = 4;
const STITCH_FREEZE_GUARD_SECONDS = 2;
const STITCH_LEFT_RAMP_SECONDS = 2;
const STITCH_RIGHT_RAMP_SECONDS = 1;
const STITCH_DILATION_FRAMES = 1;
const WORD_BOUNDARY_BLANK_HOPS = 134;
const MIN_VIEW_WEIGHT = 1e-3;
const UNCOVERED_LOG_PROB = -30;

function frequencyBinRange(sampleRate: number, fftLength: number, minHz: number, maxHz: number) {
  const binHz = sampleRate / fftLength;
  return { startBin: Math.ceil(minHz / binHz), stopBin: Math.floor(maxHz / binHz) + 1 };
}

/** Spectrogram van een stuk audio (al op sample_rate), genormaliseerd. */
export function audioToSpectrogram(audio: Float32Array, m: DeepCwMeta): { data: Float32Array; frames: number; bins: number } {
  const fftLength = m.fft_length;
  const hopLength = m.hop_length;
  const bins = m.spectrogram_frequency_bins;
  const { startBin, stopBin } = frequencyBinRange(m.sample_rate, fftLength, m.spectrogram_min_freq_hz, m.spectrogram_max_freq_hz);
  if (stopBin - startBin !== bins) throw new Error(`DeepCW: ${bins} bins verwacht, ${stopBin - startBin} berekend`);
  if (audio.length < fftLength) return { data: new Float32Array(0), frames: 0, bins };

  const pad = Math.floor(fftLength / 2);
  const padded = new Float32Array(audio.length + pad * 2);
  for (let i = 0; i < pad; i += 1) {
    padded[i] = audio[pad - i];
    padded[pad + audio.length + i] = audio[audio.length - 2 - i];
  }
  padded.set(audio, pad);

  const frames = 1 + Math.floor((padded.length - fftLength) / hopLength);
  const data = new Float32Array(frames * bins);
  // venster en de paar DFT-basisfuncties één keer uitrekenen
  const tw = twiddles(fftLength, startBin, stopBin);
  for (let f = 0; f < frames; f += 1) {
    const start = f * hopLength;
    for (let b = 0; b < bins; b += 1) {
      const cos = tw.cos[b];
      const sin = tw.sin[b];
      let re = 0;
      let im = 0;
      for (let n = 0; n < fftLength; n += 1) {
        const x = padded[start + n] * tw.win[n];
        re += x * cos[n];
        im += x * sin[n];
      }
      data[f * bins + b] = Math.hypot(re, im);
    }
  }
  normalizeSpectrogram(data, m);
  return { data, frames, bins };
}

const twCache = new Map<string, { win: Float32Array; cos: Float32Array[]; sin: Float32Array[] }>();
function twiddles(n: number, startBin: number, stopBin: number) {
  const key = `${n}:${startBin}:${stopBin}`;
  let t = twCache.get(key);
  if (!t) {
    const win = new Float32Array(n);
    for (let i = 0; i < n; i += 1) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    const cos: Float32Array[] = [];
    const sin: Float32Array[] = [];
    for (let bin = startBin; bin < stopBin; bin += 1) {
      const c = new Float32Array(n);
      const s = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        const a = (-2 * Math.PI * bin * i) / n;
        c[i] = Math.cos(a);
        s[i] = Math.sin(a);
      }
      cos.push(c);
      sin.push(s);
    }
    t = { win, cos, sin };
    twCache.set(key, t);
  }
  return t;
}

function normalizeSpectrogram(spec: Float32Array, m: DeepCwMeta) {
  const norm = m.normalization;
  if (!(norm.startsWith("noise_q") && norm.endsWith("_log1p"))) throw new Error(`DeepCW: normalisatie ${norm} onbekend`);
  if (spec.length === 0) return;
  const q = m.noise_level_quantile ?? 0.9;
  const sorted = Float32Array.from(spec).sort();
  const rayleigh = Math.sqrt(-2 * Math.log(1 - q));
  const noise = Math.max(sorted[Math.floor(q * (sorted.length - 1))] / rayleigh, sorted[sorted.length - 1] * NOISE_LEVEL_MIN_RELATIVE_TO_PEAK, NOISE_LEVEL_MIN);
  for (let i = 0; i < spec.length; i += 1) spec[i] = Math.log1p(spec[i] / noise);
}

const smoothstep = (v: number) => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
const viewWeight = (l: number, r: number) =>
  Math.max(MIN_VIEW_WEIGHT, smoothstep(l / STITCH_LEFT_RAMP_SECONDS) * smoothstep(r / STITCH_RIGHT_RAMP_SECONDS));

function logSoftmaxInPlace(v: Float32Array, off: number, n: number) {
  let max = -Infinity;
  for (let i = 0; i < n; i += 1) max = Math.max(max, v[off + i]);
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += Math.exp(v[off + i] - max);
  const ls = max + Math.log(sum);
  for (let i = 0; i < n; i += 1) v[off + i] -= ls;
}

function toDilatedLogProbs(logits: Float32Array, frames: number, classes: number, blank: number) {
  const lp = Float32Array.from(logits.subarray(0, frames * classes));
  for (let f = 0; f < frames; f += 1) logSoftmaxInPlace(lp, f * classes, classes);
  const d = new Float32Array(lp.length);
  for (let f = 0; f < frames; f += 1) {
    const off = f * classes;
    const first = Math.max(0, f - STITCH_DILATION_FRAMES);
    const last = Math.min(frames - 1, f + STITCH_DILATION_FRAMES);
    for (let i = 0; i < classes; i += 1) {
      let v = lp[off + i];
      if (i !== blank) for (let o = first; o <= last; o += 1) v = Math.max(v, lp[o * classes + i]);
      d[off + i] = v;
    }
    logSoftmaxInPlace(d, off, classes);
  }
  return d;
}

interface Span {
  char: string;
  startFrame: number;
  endFrame: number;
}
interface Ctx {
  previousSymbol: "none" | "char" | "space";
  blankFrames: number;
}
interface Vocab {
  chars: string[];
  blankIndex: number;
  spaceIndex: number;
  wordBoundaryFrames: number;
}

function decodeCtcGreedy(scores: Float32Array, frames: number, classes: number, v: Vocab, ctx: Ctx) {
  const argmax = new Int32Array(frames);
  for (let f = 0; f < frames; f += 1) {
    const off = f * classes;
    let best = 0;
    for (let i = 1; i < classes; i += 1) if (scores[off + i] > scores[off + best]) best = i;
    argmax[f] = best;
  }
  const idx = argmax.slice();
  if (v.spaceIndex >= 0) {
    let prev = ctx.previousSymbol === "char" ? -2 : ctx.previousSymbol === "space" ? v.spaceIndex : -1;
    let f = 0;
    while (f < frames) {
      if (idx[f] !== v.blankIndex) {
        prev = idx[f];
        f += 1;
        continue;
      }
      const runStart = f;
      while (f < frames && idx[f] === v.blankIndex) f += 1;
      const next = f < frames ? idx[f] : -1;
      const runLength = f - runStart + (runStart === 0 ? ctx.blankFrames : 0);
      if (runLength >= v.wordBoundaryFrames && prev !== -1 && prev !== v.spaceIndex && next >= 0 && next !== v.spaceIndex) {
        idx.fill(v.spaceIndex, runStart, f);
      }
    }
  }
  const spans: Span[] = [];
  let prevIdx = -1;
  let active: Span | null = null;
  for (let f = 0; f < frames; f += 1) {
    const i = idx[f];
    if (i === v.blankIndex) {
      prevIdx = -1;
      active = null;
      continue;
    }
    if (i === prevIdx) {
      if (active) active.endFrame = f;
      continue;
    }
    prevIdx = i;
    const ch = v.chars[i];
    if (!ch) {
      active = null;
      continue;
    }
    active = { char: ch, startFrame: f, endFrame: f };
    spans.push(active);
  }
  return { spans, argmax };
}

function toLaneText(spans: Span[], prependSpace: boolean) {
  let text = "";
  let lead = prependSpace;
  let pendingSpace = false;
  for (const s of spans) {
    if (/\s/.test(s.char)) {
      if (text.length === 0) lead = true;
      else pendingSpace = true;
      continue;
    }
    if (pendingSpace) {
      text += " ";
      pendingSpace = false;
    }
    text += s.char;
  }
  return { text, prependSpace: lead };
}

class PosteriorStitcher {
  readonly hopLength: number;
  readonly framesPerSecond: number;
  readonly maxSegmentSamples: number;
  private leftContextFrames: number;
  private freezeGuardFrames: number;
  private vocab: Vocab;
  private classes: number;
  private rowBase = 0;
  private sums = new Float32Array(0);
  private weights = new Float32Array(0);
  coveredEnd = 0;
  frozenEnd = 0;
  private committedEnd = 0;
  private ctx: Ctx = { previousSymbol: "none", blankFrames: 0 };
  private hasCommitted = false;

  constructor(m: DeepCwMeta) {
    const stride = m.output_time_stride ?? 1;
    this.hopLength = m.hop_length * stride;
    this.framesPerSecond = m.sample_rate / this.hopLength;
    this.maxSegmentSamples = Math.round(MAX_SEGMENT_SECONDS * m.sample_rate);
    this.leftContextFrames = Math.round((STITCH_LEFT_CONTEXT_SECONDS * m.sample_rate) / this.hopLength);
    this.freezeGuardFrames = Math.round((STITCH_FREEZE_GUARD_SECONDS * m.sample_rate) / this.hopLength);
    this.vocab = {
      chars: m.chars,
      blankIndex: m.blank_index,
      spaceIndex: m.chars.indexOf(" "),
      wordBoundaryFrames: Math.ceil(WORD_BOUNDARY_BLANK_HOPS / stride),
    };
    this.classes = m.num_classes;
  }

  get contextStartFrame() {
    return Math.max(0, this.frozenEnd - this.leftContextFrames);
  }

  windowStartFrame(endSample: number) {
    return Math.max(this.contextStartFrame, Math.ceil((endSample - this.maxSegmentSamples) / this.hopLength));
  }

  addWindow(startFrame: number, logits: Float32Array, frameCount: number, isFinal: boolean) {
    if (frameCount <= 0) {
      if (isFinal) this.frozenEnd = this.coveredEnd;
      return;
    }
    const C = this.classes;
    const endFrame = startFrame + frameCount;
    this.ensureRows(endFrame);
    const lp = toDilatedLogProbs(logits, frameCount, C, this.vocab.blankIndex);
    for (let f = Math.max(0, this.frozenEnd - startFrame); f < frameCount; f += 1) {
      const w = viewWeight(startFrame === 0 ? Infinity : f / this.framesPerSecond, isFinal ? Infinity : (frameCount - 1 - f) / this.framesPerSecond);
      const row = startFrame + f - this.rowBase;
      for (let i = 0; i < C; i += 1) this.sums[row * C + i] += w * lp[f * C + i];
      this.weights[row] += w;
    }
    this.coveredEnd = Math.max(this.coveredEnd, endFrame);
    this.frozenEnd = isFinal ? this.coveredEnd : Math.max(this.frozenEnd, endFrame - this.freezeGuardFrames);
  }

  take(final = false) {
    const startFrame = this.committedEnd;
    const frameCount = this.coveredEnd - startFrame;
    if (frameCount <= 0) return { committed: null, pending: toLaneText([], false) };
    const startsWord = !this.hasCommitted || this.ctx.previousSymbol === "space";
    const { spans: rel, argmax } = decodeCtcGreedy(this.readScores(startFrame, this.coveredEnd), frameCount, this.classes, this.vocab, this.ctx);
    const spans = rel.map((s) => ({ ...s, startFrame: s.startFrame + startFrame, endFrame: s.endFrame + startFrame }));
    const limit = final ? Infinity : this.frozenEnd;
    let n = 0;
    for (let i = 0; i < spans.length; i += 1) {
      if (spans[i].endFrame + 1 >= limit) break;
      if (!/\s/.test(spans[i].char)) n = i + 1;
    }
    let committed: { text: string; prependSpace: boolean } | null = null;
    if (n > 0) {
      const cs = spans.slice(0, n);
      committed = toLaneText(cs, startsWord);
      this.hasCommitted = true;
      this.committedEnd = cs[n - 1].endFrame + 1;
      this.ctx = { previousSymbol: "char", blankFrames: 0 };
    }
    const remaining = spans.slice(n);
    const nextChar = remaining.find((s) => !/\s/.test(s.char));
    const releaseEnd = Math.min(final ? this.coveredEnd : this.frozenEnd, nextChar?.startFrame ?? Infinity) - 1;
    let { previousSymbol, blankFrames } = this.ctx;
    for (let f = this.committedEnd; f < releaseEnd; f += 1) {
      if (argmax[f - startFrame] === this.vocab.spaceIndex) {
        previousSymbol = "space";
        blankFrames = 0;
      } else blankFrames += 1;
    }
    if (releaseEnd > this.committedEnd) {
      this.ctx = { previousSymbol, blankFrames };
      this.committedEnd = releaseEnd;
    }
    this.dropRowsBefore(this.committedEnd);
    const pending = toLaneText(
      remaining.filter((s) => s.endFrame >= this.committedEnd),
      !this.hasCommitted || this.ctx.previousSymbol === "space",
    );
    return { committed, pending };
  }

  private ensureRows(endFrame: number) {
    const rows = endFrame - this.rowBase;
    if (rows <= this.weights.length) return;
    const cap = Math.max(rows, this.weights.length * 2, 256);
    const sums = new Float32Array(cap * this.classes);
    sums.set(this.sums);
    const weights = new Float32Array(cap);
    weights.set(this.weights);
    this.sums = sums;
    this.weights = weights;
  }

  private dropRowsBefore(frame: number) {
    const drop = Math.min(frame - this.rowBase, this.weights.length);
    if (drop <= 0) return;
    this.sums.copyWithin(0, drop * this.classes);
    this.sums.fill(0, this.sums.length - drop * this.classes);
    this.weights.copyWithin(0, drop);
    this.weights.fill(0, this.weights.length - drop);
    this.rowBase += drop;
  }

  private readScores(startFrame: number, endFrame: number) {
    const C = this.classes;
    const s = new Float32Array((endFrame - startFrame) * C);
    for (let f = startFrame; f < endFrame; f += 1) {
      const row = f - this.rowBase;
      const t = (f - startFrame) * C;
      const w = this.weights[row];
      if (!(w > 0)) {
        s.fill(UNCOVERED_LOG_PROB, t, t + C);
        s[t + this.vocab.blankIndex] = 0;
        continue;
      }
      for (let i = 0; i < C; i += 1) s[t + i] = this.sums[row * C + i] / w;
    }
    return s;
  }
}

/**
 * Doorlopende decoder: `push` audio op sample_rate (de toon op ~800 Hz),
 * `step` elke seconde. Geeft nieuwe zekere tekst en de nog onzekere rest.
 */
export class DeepCwStream {
  private stitcher: PosteriorStitcher;
  private buf = new Float32Array(0);
  private base = 0; // absoluut nummer van buf[0]
  private total = 0; // aantal samples ooit ontvangen
  private lastStep = 0;
  private transcript = "";

  constructor(
    private meta: DeepCwMeta,
    private run: RunModel,
  ) {
    this.stitcher = new PosteriorStitcher(meta);
  }

  push(samples: Float32Array) {
    const keepFrom = Math.max(this.base, this.stitcher.contextStartFrame * this.stitcher.hopLength - this.meta.fft_length);
    const drop = Math.max(0, keepFrom - this.base);
    const next = new Float32Array(this.buf.length - drop + samples.length);
    next.set(this.buf.subarray(drop));
    next.set(samples, this.buf.length - drop);
    this.buf = next;
    this.base += drop;
    this.total += samples.length;
  }

  /** Genoeg nieuwe audio voor een volgende stap? */
  ready() {
    const sr = this.meta.sample_rate;
    return this.total >= MIN_PENDING_SECONDS * sr && this.total - this.lastStep >= STEP_SECONDS * sr;
  }

  async step(): Promise<{ committed: string; pending: string }> {
    const end = this.total;
    this.lastStep = end;
    const startFrame = Math.max(this.stitcher.windowStartFrame(end), Math.ceil(this.base / this.stitcher.hopLength));
    const startSample = startFrame * this.stitcher.hopLength;
    const audio = this.buf.subarray(startSample - this.base, end - this.base);
    const spec = audioToSpectrogram(audio, this.meta);
    if (spec.frames === 0) return { committed: "", pending: "" };
    const out = await this.run(spec.data, spec.frames, spec.bins);
    this.stitcher.addWindow(startFrame, out.data, out.frames, false);
    const { committed, pending } = this.stitcher.take(false);
    let text = "";
    if (committed?.text) {
      text = (committed.prependSpace && this.transcript ? " " : "") + committed.text;
      this.transcript = (this.transcript + text).slice(-2000);
    }
    const pend = pending.text ? (pending.prependSpace && (this.transcript || text) ? " " : "") + pending.text : "";
    return { committed: text, pending: pend };
  }
}

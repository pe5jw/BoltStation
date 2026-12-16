// Tekst naar spraak voor de spraakgeheugens (DVK): Piper (lokaal, via de desktop-app)
// en dezelfde nabewerking als dvk_tts.py: banddoorlaat 100–3000 Hz (4e orde Butterworth,
// nul-fase), zachte compressie, nogmaals bandbegrenzen, naar 48 kHz, stilte wegknippen,
// piek op −3 dBFS.

export type TtsLang = "en" | "nl";
export type TtsGender = "man" | "vrouw";

export interface TtsSlot {
  text: string;
  lang: TtsLang;
  gender: TtsGender;
  /** eigen snelheid voor dit geheugen; leeg = de algemene snelheid */
  speed?: number;
}

export interface TtsSettings {
  voices: Record<TtsLang, Record<TtsGender, string>>;
  /** spreker bij stemmen met meerdere sprekers (bv. nl_NL-mls-medium) */
  speakers?: Record<string, number>;
  /** 1.0 = normaal, < 1 = langzamer (beter voor DX) */
  speed: number;
  low: number;
  high: number;
  peakDb: number;
  /** uitspraak per taal: regels "zoek=vervang" */
  replace: Record<TtsLang, string>;
  /** roepletters (bv. PA6D) automatisch spellen in het NAVO-alfabet; standaard aan */
  spell?: boolean;
  slots: Record<string, TtsSlot>;
}

export const TTS_DEFAULTS: TtsSettings = {
  voices: {
    en: { man: "en_US-bryce-medium", vrouw: "en_US-kristin-medium" },
    nl: { man: "nl_BE-rdh-medium", vrouw: "nl_BE-nathalie-x_low" },
  },
  speakers: {},
  speed: 0.95,
  spell: true,
  low: 100,
  high: 3000,
  peakDb: -3,
  replace: { en: "PE5JW=Papa Echo Five Juliet Whiskey\n599=five nine nine", nl: "PE5JW=Papa Echo Vijf Juliet Whiskey" },
  slots: {},
};

export function mergeTtsSettings(v: Partial<TtsSettings> | null | undefined): TtsSettings {
  const d = TTS_DEFAULTS;
  return {
    ...d,
    ...v,
    voices: { en: { ...d.voices.en, ...v?.voices?.en }, nl: { ...d.voices.nl, ...v?.voices?.nl } },
    replace: { ...d.replace, ...v?.replace },
    speakers: { ...v?.speakers },
    slots: { ...v?.slots },
  };
}

// ── tekst ─────────────────────────────────────────────────────────────────

/** "zoek=vervang"-regels; langste eerst, zodat PE5JW vóór PE gaat. */
export function parseReplacements(src: string): [string, string][] {
  const pairs: [string, string][] = [];
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const a = line.slice(0, i).trim();
    if (a) pairs.push([a, line.slice(i + 1).trim()]);
  }
  return pairs.sort((x, y) => y[0].length - x[0].length);
}

export interface ReplacementIssue {
  /** regelnummer, vanaf 1 */
  line: number;
  text: string;
  why: "no-eq" | "no-key" | "dup";
  /** voorstel bij een regel zonder '=' (bv. "PA6D-Papa…" → "PA6D=Papa…") */
  fix?: string;
}

/** Regels die parseReplacements overslaat (of die niets doen), met de reden. */
export function replacementIssues(src: string): ReplacementIssue[] {
  const out: ReplacementIssue[] = [];
  const seen = new Set<string>();
  src.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    if (!line.includes("=")) {
      const m = /^([^\s:\-–]+)\s*[:\-–]\s*(.+)$/.exec(line) ?? /^(\S+)\s+(.+)$/.exec(line);
      out.push({ line: i + 1, text: line, why: "no-eq", fix: m ? `${m[1]}=${m[2]}` : undefined });
      return;
    }
    const key = line.slice(0, line.indexOf("=")).trim();
    if (!key) {
      out.push({ line: i + 1, text: line, why: "no-key" });
      return;
    }
    const k = key.toLowerCase();
    if (seen.has(k)) out.push({ line: i + 1, text: line, why: "dup" });
    seen.add(k);
  });
  return out;
}

const NATO: Record<string, string> = {
  A: "Alpha", B: "Bravo", C: "Charlie", D: "Delta", E: "Echo", F: "Foxtrot", G: "Golf", H: "Hotel",
  I: "India", J: "Juliet", K: "Kilo", L: "Lima", M: "Mike", N: "November", O: "Oscar", P: "Papa",
  Q: "Quebec", R: "Romeo", S: "Sierra", T: "Tango", U: "Uniform", V: "Victor", W: "Whiskey",
  X: "X-ray", Y: "Yankee", Z: "Zulu",
};
const DIGITS: Record<TtsLang, string[]> = {
  en: ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"],
  nl: ["Nul", "Eén", "Twee", "Drie", "Vier", "Vijf", "Zes", "Zeven", "Acht", "Negen"],
};
const STROKE: Record<TtsLang, string> = { en: "stroke", nl: "streep" };

/** Iets dat op een roepnaam lijkt: prefix (1–2 tekens), cijfer, 1–4 letters; eventueel /P, PA/… */
const CALL_RE = /\b(?:[A-Z0-9]{1,4}\/)?(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])[0-9][A-Z]{1,4}(?:\/[A-Z0-9]{1,4})?\b/gi;

export function spellCall(call: string, lang: TtsLang): string {
  return [...call.toUpperCase()]
    .map((c) => (c === "/" ? STROKE[lang] : /[0-9]/.test(c) ? DIGITS[lang][Number(c)] : (NATO[c] ?? c)))
    .join(" ");
}

/** Roepletters in een tekst vervangen door NAVO-spelling. */
export function spellCallsigns(text: string, lang: TtsLang): string {
  return text.replace(CALL_RE, (m) => spellCall(m, lang));
}

/** De tekst zoals Piper hem krijgt: eerst de eigen uitspraakregels, dan roepletters spellen. */
export function spokenText(slot: TtsSlot, s: TtsSettings): string {
  const t = applyReplacements(slot.text, parseReplacements(s.replace[slot.lang] ?? ""));
  return s.spell === false ? t : spellCallsigns(t, slot.lang);
}

export function applyReplacements(text: string, pairs: [string, string][]): string {
  for (const [a, b] of pairs) {
    const re = new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    text = text.replace(re, b);
  }
  return text;
}

// ── audio ─────────────────────────────────────────────────────────────────

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** RBJ-biquad (laag- of hoogdoorlaat). */
function biquad(type: "lp" | "hp", f: number, q: number, rate: number): Biquad {
  const w = (2 * Math.PI * f) / rate;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al;
  const b0 = type === "lp" ? (1 - c) / 2 : (1 + c) / 2;
  const b1 = type === "lp" ? 1 - c : -(1 + c);
  return { b0: b0 / a0, b1: b1 / a0, b2: b0 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
}

function runBiquad(x: Float64Array, q: Biquad) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = q.b0 * v + q.b1 * x1 + q.b2 * x2 - q.a1 * y1 - q.a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
}

/** 4e orde Butterworth-hoog- en -laagdoorlaat, vooruit én achteruit (nul-fase, zoals sosfiltfilt). */
export function bandpassZeroPhase(x: Float64Array, low: number, high: number, rate: number) {
  high = Math.min(high, rate * 0.475);
  // Butterworth 4e orde = twee biquads met Q 0,5412 en 1,3066
  const qs = [0.5411961, 1.3065630];
  const stages = [...qs.map((q) => biquad("hp", low, q, rate)), ...qs.map((q) => biquad("lp", high, q, rate))];
  for (const s of stages) runBiquad(x, s);
  x.reverse();
  for (const s of stages) runBiquad(x, s);
  x.reverse();
}

/** Resamplen met een Kaiser-venster-sinc (goede kwaliteit voor korte stukken). */
export function resample(x: Float64Array, from: number, to: number): Float64Array {
  if (from === to) return x;
  const ratio = to / from;
  const n = Math.floor(x.length * ratio);
  const out = new Float64Array(n);
  const cutoff = Math.min(1, ratio) * 0.95; // t.o.v. de laagste Nyquist
  const half = 24;
  const beta = 8.6;
  const i0 = (v: number) => {
    let s = 1, t = 1;
    for (let k = 1; k < 20; k++) {
      t *= (v / (2 * k)) ** 2;
      s += t;
    }
    return s;
  };
  const i0b = i0(beta);
  for (let j = 0; j < n; j++) {
    const t = j / ratio;
    const c = Math.floor(t);
    let acc = 0;
    for (let k = c - half + 1; k <= c + half; k++) {
      if (k < 0 || k >= x.length) continue;
      const d = t - k;
      const arg = Math.PI * d * cutoff;
      const sinc = arg === 0 ? 1 : Math.sin(arg) / arg;
      const r = d / half;
      const w = Math.abs(r) >= 1 ? 0 : i0(beta * Math.sqrt(1 - r * r)) / i0b;
      acc += x[k] * sinc * w;
    }
    out[j] = acc * cutoff;
  }
  return out;
}

export interface ProcessOptions {
  low: number;
  high: number;
  peakDb: number;
  outRate: number;
}

/** Nabewerking van de Piper-uitvoer, zoals process() in dvk_tts.py. */
export function processTts(input: Float32Array | Float64Array, rate: number, o: ProcessOptions): Float32Array {
  let a: Float64Array = Float64Array.from(input);
  if (!a.length) return new Float32Array(0);
  // DC eraf
  let mean = 0;
  for (const v of a) mean += v / a.length;
  for (let i = 0; i < a.length; i++) a[i] -= mean;
  // bandfilter
  bandpassZeroPhase(a, o.low, o.high, rate);
  // compressie: naar ≈ −15 dBFS RMS, dan tanh als zachte begrenzer
  let ss = 0;
  for (const v of a) ss += v * v;
  const rms = Math.sqrt(ss / a.length) + 1e-9;
  const g = 0.18 / rms;
  const t18 = Math.tanh(1.8);
  for (let i = 0; i < a.length; i++) a[i] = Math.tanh(a[i] * g * 1.8) / t18;
  // tanh maakt boventonen: opnieuw bandbegrenzen
  bandpassZeroPhase(a, o.low, o.high, rate);
  // naar de uitvoer-samplerate
  a = resample(a, rate, o.outRate);
  // stilte aan begin en eind weg, 50 ms marge
  let pk = 0;
  for (const v of a) pk = Math.max(pk, Math.abs(v));
  const thr = 0.02 * pk;
  let s = 0;
  while (s < a.length && Math.abs(a[s]) <= thr) s++;
  let e = a.length - 1;
  while (e > s && Math.abs(a[e]) <= thr) e--;
  const pad = Math.round(0.05 * o.outRate);
  a = a.slice(Math.max(0, s - pad), Math.min(a.length, e + pad));
  // piek normaliseren
  pk = 0;
  for (const v of a) pk = Math.max(pk, Math.abs(v));
  const target = Math.pow(10, o.peakDb / 20);
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = (a[i] / (pk + 1e-9)) * target;
  return out;
}

// ── desktop-app (Piper) ─────────────────────────────────────────────────────

export interface TtsVoice {
  id: string;
  lang: TtsLang;
  license: string;
  note: string;
  installed: boolean;
  custom: boolean;
}
export interface TtsStatus {
  piper: boolean;
  dir: string;
  voices: TtsVoice[];
}

const inApp = () => "__TAURI_INTERNALS__" in window;
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export const ttsAvailable = inApp;
export const ttsStatus = () => call<TtsStatus>("tts_status");
export const ttsInstallPiper = () => call<TtsStatus>("tts_install_piper");
export const ttsInstallVoice = (id: string) => call<TtsStatus>("tts_install_voice", { id });
export const ttsRemoveVoice = (id: string) => call<TtsStatus>("tts_remove_voice", { id });
export const ttsOpenDir = () => call<void>("tts_open_dir");
export async function ttsLoadSettings(): Promise<TtsSettings> {
  return mergeTtsSettings(await call<Partial<TtsSettings>>("tts_settings").catch(() => null));
}
export const ttsSaveSettings = (s: TtsSettings) => call<void>("tts_set_settings", { settings: s });

/** Tekst → 48 kHz-audio, klaar voor een DVK-geheugen. */
export async function ttsGenerate(slot: TtsSlot, s: TtsSettings): Promise<Float32Array> {
  const voice = s.voices[slot.lang][slot.gender];
  const text = spokenText(slot, s);
  const buf = await call<ArrayBuffer>("tts_synth", { text, voice, speed: slot.speed ?? s.speed, speaker: s.speakers?.[voice] ?? null });
  const rate = new DataView(buf).getUint32(0, true);
  const pcm = new Int16Array(buf.slice(4));
  const f = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
  return processTts(f, rate, { low: s.low, high: s.high, peakDb: s.peakDb, outRate: 48_000 });
}

// ── letters en cijfers voor loggers (Not1MM spelt daarmee roepnamen en nummers) ──

export const LETTER_CHARS = [..."abcdefghijklmnopqrstuvwxyz0123456789"];

/** Wat er voor één teken wordt uitgesproken: NAVO-woord, cijfer in de taal, of gewoon de letter. */
export function letterText(c: string, lang: TtsLang, nato: boolean): string {
  if (/[0-9]/.test(c)) return DIGITS[lang][Number(c)];
  return nato ? NATO[c.toUpperCase()] : c.toUpperCase();
}

/** Status van data/dvk/letters (alleen in de app). */
export async function lettersStatus(): Promise<{ count: number; dir: string }> {
  return call("dvk_letters_status");
}

/**
 * a.wav … z.wav en 0.wav … 9.wav maken in data/dvk/letters met de gekozen stem.
 * Eigen uitspraakregels gelden ook hier (bv. "Juliet=Juliett").
 */
export async function makeLetters(
  s: TtsSettings,
  lang: TtsLang,
  gender: TtsGender,
  nato: boolean,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const { encodeWav } = await import("./txaudio");
  const { invoke } = await import("@tauri-apps/api/core");
  const settings: TtsSettings = { ...s, spell: false };
  let done = 0;
  for (const c of LETTER_CHARS) {
    const samples = await ttsGenerate({ text: letterText(c, lang, nato), lang, gender }, settings);
    await invoke("dvk_letter_save", encodeWav(samples), { headers: { name: c } });
    onProgress?.(++done, LETTER_CHARS.length);
  }
}

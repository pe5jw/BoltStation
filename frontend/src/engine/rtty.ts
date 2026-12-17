// RTTY (Baudot/ITA2) zenden en ontvangen via audio (AFSK).
// Zenden: fase-continue FSK, 1 startbit, 5 databits, 1,5 stopbit.
// Ontvangen: twee toonfilters (mark/space) en een UART die op startbits synchroniseert.

import type { EngineClient } from "./client";
import { playToAir, setCurrentTx, txFailure, txPlaying } from "./txaudio";

import { T } from "../i18n";
export interface RttySettings {
  /** laagste toon in Hz (standaard 2125) */
  lowHz: number;
  shiftHz: number;
  baud: number;
  /** mark/space omdraaien (bovenop de automatische keuze bij USB/DIGU) */
  reverse: boolean;
  /** ontvangst: minimale toonzuiverheid 0…1 */
  squelch: number;
  /** zenden: de RTTY-generator in de engine (exacte timing, ook zonder app) of audio uit de app */
  via: "engine" | "audio";
}

export const DEFAULT_RTTY: RttySettings = { lowHz: 2125, shiftHz: 170, baud: 45.45, reverse: false, squelch: 0.12, via: "engine" };
const KEY = "boltstation.rtty";

const OLD_RTTY_F2 = "{CALL} DE {MYCALL} UR RST 599 599 NAME ... QTH ... HW? {CALL} DE {MYCALL} K";
export const RTTY_MACRO_KEY = "boltstation.rttyMacros";
const DEFAULT_RTTY_MACROS = [
  "CQ CQ DE {MYCALL} {MYCALL} {MYCALL} PSE K",
  "{CALL} DE {MYCALL} UR RST 599 599 NAME {NAME} QTH {QTH} HW? {CALL} DE {MYCALL} K",
  "{CALL} TNX QSO 73 GL DE {MYCALL} SK",
  "{MYCALL}",
  "{CALL}",
  "AGN AGN",
  "RYRYRYRYRYRYRYRY",
  "",
];
export function loadRttyMacros(): string[] {
  try {
    const m = JSON.parse(localStorage.getItem(RTTY_MACRO_KEY) ?? "null");
    if (!(Array.isArray(m) && m.length === 8)) return DEFAULT_RTTY_MACROS;
    // oude standaardmacro met "NAME ... QTH ..." → stationsgegevens invullen
    return m.map((x: string, i: number) => (x === OLD_RTTY_F2 ? DEFAULT_RTTY_MACROS[i] : x));
  } catch {
    return DEFAULT_RTTY_MACROS;
  }
}

export function loadRtty(): RttySettings {
  try {
    const s = { ...DEFAULT_RTTY, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    // oude standaard (25) hoorde bij de oude squelch die bijna nooit sloot
    if (s.squelch === 0.25) s.squelch = DEFAULT_RTTY.squelch;
    return s;
  } catch {
    return DEFAULT_RTTY;
  }
}
export function saveRtty(s: RttySettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* niet erg */
  }
}

/**
 * Welke audiotoon is mark? RTTY-afspraak: mark is de hogere RF-frequentie.
 * In LSB/DIGL wordt een lagere audiotoon een hogere RF → mark = lage toon.
 * In USB/DIGU is het andersom.
 */
export function tones(s: RttySettings, engineMode: string | undefined) {
  const low = s.lowHz;
  const high = s.lowHz + s.shiftHz;
  const lowIsMark = (engineMode === "LSB" || engineMode === "DIGL" || engineMode === "CWL") !== s.reverse;
  return lowIsMark ? { mark: low, space: high } : { mark: high, space: low };
}

// ── Baudot ITA2 ─────────────────────────────────────────────────────────

export const LTRS = "\0E\nA SIU\rDRJNFCKTZLWHYPQOBG\u000eMXV\u000f";
export const FIGS = "\x003\n- '87\r$4\x07,!:(5\")2#6019?&\u000e./;\u000f";
export const C_FIGS = 27;
export const C_LTRS = 31;

export function encodeBaudot(text: string): number[] {
  const out: number[] = [C_LTRS, C_LTRS];
  let figs = false;
  let afterSpace = false;
  for (const raw of text.toUpperCase().replace(/\r?\n/g, "\r\n")) {
    const ch = raw;
    if (ch === " " || ch === "\r" || ch === "\n") {
      out.push(LTRS.indexOf(ch));
      afterSpace = ch === " ";
      continue;
    }
    const li = LTRS.indexOf(ch);
    const fi = FIGS.indexOf(ch);
    if (li > 0 && li !== C_FIGS && li !== C_LTRS) {
      if (figs) out.push(C_LTRS);
      figs = false;
      out.push(li);
    } else if (fi > 0 && fi !== C_FIGS && fi !== C_LTRS) {
      // ontvangers schakelen na een spatie vaak terug naar letters (USOS): opnieuw FIGS sturen
      if (!figs || afterSpace) out.push(C_FIGS);
      figs = true;
      out.push(fi);
    }
    afterSpace = false;
  }
  out.push(C_LTRS);
  return out;
}

// ── Zenden ──────────────────────────────────────────────────────────────

/** Tekst → audio (48 kHz). */
export function modulate(text: string, s: RttySettings, engineMode: string | undefined, rate = 48000): Float32Array {
  const { mark, space } = tones(s, engineMode);
  const bitSamples = rate / s.baud;
  const bits: number[] = [];
  const pushBits = (v: number, n: number) => bits.push(...Array(Math.round(n * 2)).fill(v)); // halve bits
  pushBits(1, 8); // ~180 ms mark vooraf
  for (const c of encodeBaudot(text)) {
    pushBits(0, 1);
    for (let i = 0; i < 5; i++) pushBits((c >> i) & 1, 1);
    pushBits(1, 1.5);
  }
  pushBits(1, 4);
  const half = bitSamples / 2;
  const n = Math.ceil(bits.length * half);
  const out = new Float32Array(n);
  // frequentie licht afvlakken (1 ms) tegen klikken; fase-continu
  const smooth = Math.max(1, Math.round(rate * 0.001));
  let f = mark;
  let phase = 0;
  const ramp = Math.round(rate * 0.005);
  for (let i = 0; i < n; i++) {
    const target = bits[Math.min(bits.length - 1, Math.floor(i / half))] ? mark : space;
    f += (target - f) / smooth;
    phase += (2 * Math.PI * f) / rate;
    if (phase > Math.PI * 2) phase -= Math.PI * 2;
    const env = Math.min(1, i / ramp, (n - i) / ramp);
    out[i] = 0.8 * env * Math.sin(phase);
  }
  return out;
}

export function sendRtty(engine: EngineClient, text: string, s = loadRtty()): Promise<boolean> {
  if ((s.via ?? "engine") === "engine" && !engineRttyMissing) return sendRttyEngine(engine, text, s);
  const mode = engine.state.get()?.mode;
  return playToAir(engine, modulate(text, s, mode), { label: T("RTTY"), tailMs: 60 });
}

/** De engine heeft geen RTTY-generator (oude engine): dan audio uit de app. */
let engineRttyMissing = false;
let engineWait: Promise<boolean> | null = null;

/**
 * RTTY uit de engine: tekst naar de wachtrij en meteen "drain" (afmaken, dan RX).
 * Een volgende tekst tijdens het zenden sluit gewoon aan. Klaar = de engine is weer idle.
 */
async function sendRttyEngine(engine: EngineClient, text: string, s: RttySettings): Promise<boolean> {
  const lock = engine.txLock.get();
  if (lock) {
    txFailure.set(lock);
    return false;
  }
  txFailure.set(null);
  const st = await engine.rttySend({
    text,
    centerHz: Math.round(s.lowHz + s.shiftHz / 2),
    settings: {
      baud: s.baud === 45.45 ? 45.4545454545 : s.baud,
      shiftHz: s.shiftHz,
      reverse: s.reverse,
      stopBits: 1.5,
      uos: true,
      fill: "Ltrs",
      startCrlf: false,
      idleTimeoutS: 5,
    },
  });
  if (!st) {
    const err = engine.lastError.get() ?? "";
    if (/HTTP 404/.test(err)) {
      // oude engine zonder RTTY-generator: voortaan audio uit de app
      engineRttyMissing = true;
      return sendRtty(engine, text, { ...s, via: "audio" });
    }
    txFailure.set(err || T("RTTY: de engine weigerde"));
    return false;
  }
  await engine.rttyStop("drain");
  const chars = text.length;
  txPlaying.set({ label: T("RTTY"), startedMs: Date.now(), durationMs: ((chars * 7.5) / s.baud) * 1000 + 600 });
  setCurrentTx({ stop: () => void engine.rttyStop("stop") });
  if (!engineWait) {
    engineWait = (async () => {
      // wachten tot de engine klaar is (of de zender wegviel)
      for (;;) {
        await new Promise((r) => window.setTimeout(r, 250));
        const now = await engine.rttyStatus().catch(() => null);
        if (!now || !now.active || now.owner !== "boltstation") {
          if (now?.lastError) txFailure.set(now.lastError);
          return !now?.lastError;
        }
      }
    })().finally(() => {
      engineWait = null;
      txPlaying.set(null);
      setCurrentTx(null);
    });
  }
  return engineWait;
}

// ── Ontvangen ───────────────────────────────────────────────────────────

/**
 * Signaalkwaliteit 0…1 (squelch en kwaliteitsbalk), uit het gemiddelde over
 * ~150 ms van |mark − space| / (mark + space) per sample. Bij alleen ruis ligt dat
 * rond NOISE_Q (twee ruisomhullenden), bij een schoon signaal dicht bij 1;
 * omgerekend zodat ruis ≈ 0 en een schoon signaal ≈ 1.
 */
export const NOISE_Q = 0.31;
export function signalQuality(qAvg: number) {
  return Math.max(0, Math.min(1, (qAvg - NOISE_Q) / (0.95 - NOISE_Q)));
}

export class ToneFilter {
  private re = [0, 0, 0];
  private im = [0, 0, 0];
  private ph = 0;
  constructor(
    private hz: number,
    private rate: number,
    private a: number,
  ) {}
  /** geeft de amplitude van deze toon */
  step(x: number) {
    this.ph += (2 * Math.PI * this.hz) / this.rate;
    if (this.ph > Math.PI * 2) this.ph -= Math.PI * 2;
    let r = x * Math.cos(this.ph);
    let i = -x * Math.sin(this.ph);
    for (let k = 0; k < 3; k++) {
      this.re[k] += this.a * (r - this.re[k]);
      this.im[k] += this.a * (i - this.im[k]);
      r = this.re[k];
      i = this.im[k];
    }
    return Math.hypot(r, i);
  }
}

export class RttyDecoder {
  private markF!: ToneFilter;
  private spaceF!: ToneFilter;
  private key = "";
  private figs = false;
  // UART
  private state: "idle" | "start" | "data" | "stop" = "idle";
  private count = 0;
  private bit = 0;
  private value = 0;
  private bitSamples = 0;
  private prev = 1;
  private sumM = 0;
  private sumS = 0;
  private n = 0;
  /** voor de afstemindicator: gemiddelde mark/space-amplitude; quality = signaalkwaliteit (squelch) */
  level = { mark: 0, space: 0, quality: 0 };
  private qAvg = 0;
  private qA = 0;

  constructor(
    private settings: () => RttySettings,
    private engineMode: () => string | undefined,
    private onChar: (c: string) => void,
  ) {}

  private setup(rate: number) {
    const s = this.settings();
    const t = tones(s, this.engineMode());
    const key = `${rate}|${t.mark}|${t.space}|${s.baud}`;
    if (key === this.key) return;
    this.key = key;
    const cutoff = s.baud * 1.1;
    const a = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
    this.markF = new ToneFilter(t.mark, rate, a);
    this.spaceF = new ToneFilter(t.space, rate, a);
    this.bitSamples = rate / s.baud;
    this.qA = 1 - Math.exp(-1 / (rate * 0.15)); // ~150 ms
    this.state = "idle";
  }

  push(samples: Float32Array, rate: number) {
    this.setup(rate);
    for (let i = 0; i < samples.length; i++) {
      const m = this.markF.step(samples[i]);
      const sp = this.spaceF.step(samples[i]);
      this.sumM += m;
      this.sumS += sp;
      this.n++;
      if (this.n >= rate / 20) {
        const am = this.sumM / this.n;
        const as = this.sumS / this.n;
        this.level = { mark: am, space: as, quality: signalQuality(this.qAvg) };
        this.sumM = this.sumS = this.n = 0;
      }
      const tot = m + sp + 1e-9;
      this.qAvg += this.qA * (Math.abs(m - sp) / tot - this.qAvg);
      this.uart(m > sp ? 1 : 0, true);
    }
  }

  private uart(b: number, open: boolean) {
    switch (this.state) {
      case "idle":
        if (this.prev === 1 && b === 0) {
          this.state = "start";
          this.count = 0;
        }
        break;
      case "start":
        if (++this.count >= this.bitSamples / 2) {
          if (b === 0 && open) {
            this.state = "data";
            this.count = 0;
            this.bit = 0;
            this.value = 0;
          } else this.state = "idle";
        }
        break;
      case "data":
        if (++this.count >= this.bitSamples) {
          this.count = 0;
          this.value |= b << this.bit;
          if (++this.bit === 5) this.state = "stop";
        }
        break;
      case "stop":
        if (++this.count >= this.bitSamples) {
          // squelch: alleen tekens als er een duidelijk signaal is (kwaliteit over ~150 ms)
          if (b === 1 && open && signalQuality(this.qAvg) >= this.settings().squelch) this.emit(this.value);
          this.state = "idle";
        }
        break;
    }
    this.prev = b;
  }

  private emit(code: number) {
    if (code === C_FIGS) return void (this.figs = true);
    if (code === C_LTRS) return void (this.figs = false);
    const ch = (this.figs ? FIGS : LTRS)[code];
    if (ch === " ") this.figs = false; // USOS
    if (!ch || ch === "\0" || ch === "\x07" || ch === "\r") return;
    this.onChar(ch);
  }

  reset() {
    this.key = "";
    this.figs = false;
  }
}

/** Zelftest: zenden → ontvangen zonder radio. */
export function loopbackTest(text: string, s = DEFAULT_RTTY): string {
  let out = "";
  const dec = new RttyDecoder(
    () => s,
    () => "DIGL",
    (c) => (out += c),
  );
  const audio = modulate(text, s, "DIGL");
  // ruis erbij
  const noisy = audio.map((v) => v + (Math.random() - 0.5) * 0.3);
  for (let i = 0; i < noisy.length; i += 960) dec.push(noisy.subarray(i, i + 960), 48000);
  return out;
}

/**
 * Plaats van de RTTY-tonen in RF, als afstand tot de VFO (alleen DIGL/DIGU).
 * DIGU: RF = VFO + audio; DIGL: RF = VFO − audio.
 */
export function rttyRfOffsets(engineMode: string | undefined, s: RttySettings = loadRtty()) {
  if (engineMode !== "DIGU" && engineMode !== "DIGL") return null;
  const t = tones(s, engineMode);
  const sign = engineMode === "DIGU" ? 1 : -1;
  return { mark: sign * t.mark, space: sign * t.space, center: sign * (s.lowHz + s.shiftHz / 2) };
}

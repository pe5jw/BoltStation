// Audio uitzenden via de engine: zender aan, audio in blokjes van 20 ms
// (48 kHz mono) over de bestaande verbinding sturen, zender uit.
// Gebruikt door het spraakgeheugen (DVK) en RTTY.

import { type EngineClient, Signal } from "./client";

import { T } from "../i18n";
const RATE = 48000;
const BLOCK = 960;
const LEAD_BLOCKS = 3; // ~60 ms voorsprong tegen haperingen

/** Wat er nu wordt uitgezonden (voor knoppen/indicatie), of null. */
export const txPlaying = new Signal<{ label: string; startedMs: number; durationMs: number } | null>(null);

/** Waarom de laatste uitzending niet (helemaal) doorging, of null. */
export const txFailure = new Signal<string | null>(null);

let current: { stop: () => void } | null = null;

export function stopTxAudio() {
  current?.stop();
}

/** Voor zenders buiten deze module (RTTY uit de engine): Esc/stop moet die ook stoppen. */
export function setCurrentTx(c: { stop: () => void } | null) {
  current = c;
}

/**
 * Zend `samples` (48 kHz mono, −1…1). Zet MOX aan en daarna weer uit.
 * `keyMox = false`: de aanroeper regelt zelf de zender (bv. RTTY die doorloopt).
 */
export function playToAir(
  engine: EngineClient,
  samples: Float32Array,
  opts: { label: string; keyMox?: boolean; preMs?: number; tailMs?: number } = { label: "" },
): Promise<boolean> {
  stopTxAudio();
  const lock = engine.txLock.get();
  if (lock) {
    txFailure.set(lock);
    return Promise.resolve(false);
  }
  const keyMox = opts.keyMox ?? true;
  const preMs = opts.preMs ?? 60;
  const tailMs = opts.tailMs ?? 120;
  const blocks = Math.ceil(samples.length / BLOCK);
  const silenceBlocks = Math.ceil(tailMs / 20);

  return new Promise((resolve) => {
    let stopped = false;
    let timer = 0;
    let sent = 0;
    let t0 = 0;
    let watchMox = false;
    let moxOffSince = 0;
    const finish = (ok: boolean, why?: string) => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(timer);
      current = null;
      txPlaying.set(null);
      if (why) txFailure.set(why);
      if (keyMox) void engine.setMox(false);
      resolve(ok);
    };
    current = { stop: () => finish(false) };
    txFailure.set(null);
    txPlaying.set({ label: opts.label, startedMs: Date.now(), durationMs: (samples.length / RATE) * 1000 });

    const block = new Float32Array(BLOCK);
    const pump = () => {
      if (stopped) return;
      // de engine kan de zender onderweg uitzetten (beveiliging, ander programma)
      if (keyMox && watchMox) {
        if (!engine.mox.get().mox) {
          if (!moxOffSince) moxOffSince = performance.now();
          else if (performance.now() - moxOffSince > 600)
            return finish(false, `de engine zette de zender uit na ${Math.round((performance.now() - t0) / 1000)} s${engine.lastError.get() ? `: ${engine.lastError.get()}` : ""}`);
        } else moxOffSince = 0;
      }
      const due = Math.floor((performance.now() - t0) / 20) + LEAD_BLOCKS;
      while (sent < due && sent < blocks + silenceBlocks) {
        block.fill(0);
        if (sent < blocks) block.set(samples.subarray(sent * BLOCK, Math.min(samples.length, (sent + 1) * BLOCK)));
        if (!engine.sendMicPcm(block)) return finish(false, T("geen verbinding met de engine (audio)"));
        sent++;
      }
      if (sent >= blocks + silenceBlocks && performance.now() - t0 >= (sent - LEAD_BLOCKS) * 20) finish(true);
    };

    const start = () => {
      if (stopped) return;
      t0 = performance.now();
      pump();
      timer = window.setInterval(pump, 10);
    };
    if (keyMox) {
      // eerst zeker weten dat de engine de zender aanzet; weigert hij, dan de reden tonen
      void engine.setMox(true).then((r) => {
        if (stopped) return;
        if (r === null) return finish(false, `de engine weigerde de zender: ${engine.lastError.get() ?? T("onbekende reden")}`);
        // vanaf nu bewaken we de MOX-meldingen van de engine
        window.setTimeout(() => (watchMox = true), 400);
        window.setTimeout(start, preMs);
      });
    } else start();
  });
}

// ── WAV ──────────────────────────────────────────────────────────────────

/** Mono 16-bit PCM WAV, 48 kHz. */
export function encodeWav(samples: Float32Array, rate = RATE): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const dv = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  dv.setUint32(4, 36 + samples.length * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  w(36, "data");
  dv.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Uint8Array(buf);
}

/** Elk audiobestand dat de webview kan lezen → 48 kHz mono. */
export async function decodeToMono48k(data: ArrayBuffer): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 1, RATE);
  const audio = await ctx.decodeAudioData(data.slice(0));
  const len = Math.ceil(audio.duration * RATE);
  const off = new OfflineAudioContext(1, Math.max(1, len), RATE);
  const src = off.createBufferSource();
  src.buffer = audio;
  src.connect(off.destination); // meerdere kanalen worden automatisch naar mono gemengd
  src.start();
  const out = await off.startRendering();
  return out.getChannelData(0).slice();
}

export async function resampleTo48k(s: Float32Array, rate: number): Promise<Float32Array> {
  if (rate === RATE || s.length === 0) return s;
  const len = Math.ceil((s.length * RATE) / rate);
  const off = new OfflineAudioContext(1, len, RATE);
  const b = off.createBuffer(1, s.length, rate);
  b.copyToChannel(new Float32Array(s), 0);
  const src = off.createBufferSource();
  src.buffer = b;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0).slice();
}

/** Stilte aan begin en eind wegknippen (drempel −40 dBFS), met 80 ms marge. */
export function trimSilence(s: Float32Array, threshold = 0.01): Float32Array {
  let a = 0;
  let b = s.length - 1;
  while (a < s.length && Math.abs(s[a]) < threshold) a++;
  while (b > a && Math.abs(s[b]) < threshold) b--;
  if (a >= b) return new Float32Array(0);
  const m = Math.round(0.08 * RATE);
  return s.slice(Math.max(0, a - m), Math.min(s.length, b + m));
}

/** Piekniveau naar `target` brengen (standaard −1 dBFS). */
export function normalize(s: Float32Array, target = 0.89): Float32Array {
  let peak = 0;
  for (const v of s) peak = Math.max(peak, Math.abs(v));
  if (peak < 1e-4) return s;
  const g = target / peak;
  return s.map((v) => v * g);
}

/** Lokaal laten horen (luidspreker van de pc), niet uitzenden. */
export async function previewLocal(samples: Float32Array) {
  const ctx = new AudioContext({ sampleRate: RATE });
  const b = ctx.createBuffer(1, samples.length, RATE);
  b.copyToChannel(new Float32Array(samples), 0);
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.connect(ctx.destination);
  src.start();
  src.onended = () => void ctx.close();
}

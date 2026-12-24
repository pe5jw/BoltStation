// Spraakgeheugen (DVK): opnemen via de microfoon van de engine, bewaren als WAV
// in <install>/data/dvk, en uitzenden via playToAir.

import type { EngineClient } from "./client";
import { decodeToMono48k, encodeWav, normalize, playToAir, resampleTo48k, trimSilence } from "./txaudio";

import { T } from "../i18n";
const tauri = () => import("@tauri-apps/api/core");

// Webtoegang (browser): dezelfde bestanden via de engine (patch 10).
const inApp = () => "__TAURI_INTERNALS__" in window;
let webBase = "";
/** Engine-adres voor de browser-variant (zet de app bij het starten). */
export function setDvkBase(url: string) {
  webBase = url;
}
async function web(path: string, init?: RequestInit): Promise<Response> {
  const r = await fetch(`${webBase}/api/boltstation${path}`, { credentials: "same-origin", ...init });
  if (!r.ok && r.status !== 404) throw new Error(`DVK: HTTP ${r.status}`);
  return r;
}

export const DVK_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];

// Multi-op: elke operator eigen opnames in <data>/dvk/<CALL>/. De actieve operator
// staat in <data>/dvk/operator.txt; Not1MM-plus zet die bij Ctrl+O (OPON).
export type DvkOperators = { current: string | null; list: string[] };

export async function dvkOperator(): Promise<DvkOperators> {
  if (!inApp()) return (await web("/dvk-operator")).json();
  const { invoke } = await tauri();
  return invoke<DvkOperators>("dvk_operator");
}

/** Operator kiezen; null = geen (de gewone opnames). */
export async function dvkSetOperator(op: string | null) {
  if (!inApp()) {
    await web("/dvk-operator", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operator: op }) });
  } else {
    const { invoke } = await tauri();
    await invoke("dvk_set_operator", { op });
  }
  cache.clear();
}

/** Per geheugen: grootte in bytes; `shared` = uit de gewone map (operator heeft het niet zelf). */
export async function dvkSlots(): Promise<Record<number, { bytes: number; shared: boolean }>> {
  const l = !inApp()
    ? ((await (await web("/dvk")).json()) as { slot: number; bytes: number; shared?: boolean }[])
    : await (await tauri()).invoke<{ slot: number; bytes: number; shared?: boolean }[]>("dvk_list");
  return Object.fromEntries(l.map((x) => [x.slot, { bytes: x.bytes, shared: !!x.shared }]));
}

export async function dvkList(): Promise<Record<number, number>> {
  const s = await dvkSlots();
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.bytes]));
}

export async function dvkLabels(): Promise<Record<string, string>> {
  if (!inApp()) return (await web("/dvk-labels")).json();
  const { invoke } = await tauri();
  return invoke("dvk_labels");
}
export async function dvkSetLabels(labels: Record<string, string>) {
  if (!inApp()) {
    await web("/dvk-labels", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(labels) });
    return;
  }
  const { invoke } = await tauri();
  await invoke("dvk_set_labels", { labels });
}

const cache = new Map<number, Float32Array>();
// de operator kan ook buiten de app wisselen (Not1MM-plus): cache per operator
let cacheOp: string | null | undefined;
async function checkOperator() {
  try {
    const op = (await dvkOperator()).current;
    if (op !== cacheOp) {
      cache.clear();
      cacheOp = op;
    }
  } catch {
    /* oude engine zonder operator: gewone map */
  }
}

export async function dvkSave(slot: number, samples: Float32Array) {
  if (!inApp()) {
    await web(`/dvk/${slot}`, { method: "PUT", headers: { "Content-Type": "audio/wav" }, body: encodeWav(samples) as Uint8Array<ArrayBuffer> });
    cache.set(slot, samples);
    return;
  }
  const { invoke } = await tauri();
  await invoke("dvk_save", encodeWav(samples), { headers: { slot: String(slot) } });
  cache.set(slot, samples);
}

export async function dvkLoad(slot: number): Promise<Float32Array | null> {
  await checkOperator();
  if (cache.has(slot)) return cache.get(slot)!;
  try {
    let buf: ArrayBuffer;
    if (!inApp()) {
      const r = await web(`/dvk/${slot}`);
      if (!r.ok) return null;
      buf = await r.arrayBuffer();
    } else {
      const { invoke } = await tauri();
      buf = await invoke<ArrayBuffer>("dvk_load", { slot });
    }
    const s = await decodeToMono48k(buf);
    cache.set(slot, s);
    return s;
  } catch {
    return null;
  }
}

export async function dvkDelete(slot: number) {
  if (!inApp()) await web(`/dvk/${slot}`, { method: "DELETE" });
  else {
    const { invoke } = await tauri();
    await invoke("dvk_delete", { slot });
  }
  cache.delete(slot);
}

/** Bestaand audiobestand (WAV/MP3/…) in een geheugen zetten. */
export async function dvkImport(slot: number, file: File) {
  const s = normalize(trimSilence(await decodeToMono48k(await file.arrayBuffer())));
  if (s.length === 0) throw new Error(T("Het bestand bevat alleen stilte."));
  if (s.length > 48000 * 30) throw new Error(T("Maximaal 30 seconden."));
  await dvkSave(slot, s);
  return s;
}

/** Opname starten (loopt tot dvkRecStop). Gebruikt dezelfde microfoon als Audio. */
// opnemen in de browser: microfoon van deze tablet/laptop
let rec: { ctx: AudioContext; stream: MediaStream; chunks: Float32Array[]; peak: number; t0: number } | null = null;

async function browserRecStart(): Promise<string> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(T("microfoon alleen via https (webtoegang) beschikbaar"));
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const ctx = new AudioContext({ sampleRate: 48_000 });
  await ctx.audioWorklet.addModule(new URL("mic-worklet.js", document.baseURI).href);
  const node = new AudioWorkletNode(ctx, "bs-mic", { numberOfOutputs: 0 });
  ctx.createMediaStreamSource(stream).connect(node);
  const r = { ctx, stream, chunks: [] as Float32Array[], peak: 0, t0: performance.now() };
  node.port.onmessage = (e) => {
    r.chunks.push(e.data.pcm);
    r.peak = Math.max(r.peak * 0.9, e.data.peak);
  };
  await ctx.resume();
  rec = r;
  return stream.getAudioTracks()[0]?.label || T("microfoon van de browser");
}

export async function dvkRecStart(engine: EngineClient): Promise<string> {
  if (!inApp()) return browserRecStart();
  const { invoke } = await tauri();
  let device: string | null = null;
  try {
    const d = await engine.audioDevices();
    device = d.inputs.find((x) => x.id === (d.activeInputDeviceId ?? d.inputDeviceId))?.name ?? null;
  } catch {
    /* standaardapparaat */
  }
  const r = await invoke<{ device: string }>("dvk_rec_start", { device });
  return r.device;
}

export async function dvkRecStatus() {
  if (!inApp()) return { recording: !!rec, seconds: rec ? (performance.now() - rec.t0) / 1000 : 0, peak: rec?.peak ?? 0 };
  const { invoke } = await tauri();
  return invoke<{ recording: boolean; seconds: number; peak: number }>("dvk_rec_status");
}

/** Opname stoppen → 48 kHz mono, stilte weg, niveau gelijkgetrokken. */
export async function dvkRecStop(): Promise<Float32Array> {
  let raw: Float32Array;
  let rate = 48_000;
  if (!inApp()) {
    const r = rec;
    rec = null;
    if (!r) throw new Error(T("er loopt geen opname"));
    r.stream.getTracks().forEach((t) => t.stop());
    void r.ctx.close().catch(() => {});
    raw = new Float32Array(r.chunks.reduce((a, c) => a + c.length, 0));
    let o = 0;
    for (const c of r.chunks) {
      raw.set(c, o);
      o += c.length;
    }
  } else {
    const { invoke } = await tauri();
    const buf = await invoke<ArrayBuffer>("dvk_rec_stop");
    rate = new DataView(buf).getUint32(0, true);
    raw = new Float32Array(buf.slice(4));
  }
  const s = normalize(trimSilence(await resampleTo48k(raw, rate)));
  if (s.length === 0) throw new Error(T("Alleen stilte opgenomen. Te zacht, of verkeerde microfoon?"));
  return s;
}

/** Geheugen uitzenden. */
export async function dvkPlay(engine: EngineClient, slot: number) {
  const s = await dvkLoad(slot);
  if (!s) return false;
  return playToAir(engine, s, { label: `F${slot}` });
}

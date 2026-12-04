// Spraakgeheugen (DVK): opnemen via de microfoon van de engine, bewaren als WAV
// in <install>/data/dvk, en uitzenden via playToAir.

import type { EngineClient } from "./client";
import { decodeToMono48k, encodeWav, normalize, playToAir, resampleTo48k, trimSilence } from "./txaudio";

const tauri = () => import("@tauri-apps/api/core");

export const DVK_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];

export async function dvkList(): Promise<Record<number, number>> {
  const { invoke } = await tauri();
  const l = await invoke<{ slot: number; bytes: number }[]>("dvk_list");
  return Object.fromEntries(l.map((x) => [x.slot, x.bytes]));
}

export async function dvkLabels(): Promise<Record<string, string>> {
  const { invoke } = await tauri();
  return invoke("dvk_labels");
}
export async function dvkSetLabels(labels: Record<string, string>) {
  const { invoke } = await tauri();
  await invoke("dvk_set_labels", { labels });
}

const cache = new Map<number, Float32Array>();

export async function dvkSave(slot: number, samples: Float32Array) {
  const { invoke } = await tauri();
  await invoke("dvk_save", encodeWav(samples), { headers: { slot: String(slot) } });
  cache.set(slot, samples);
}

export async function dvkLoad(slot: number): Promise<Float32Array | null> {
  if (cache.has(slot)) return cache.get(slot)!;
  const { invoke } = await tauri();
  try {
    const buf = await invoke<ArrayBuffer>("dvk_load", { slot });
    const s = await decodeToMono48k(buf);
    cache.set(slot, s);
    return s;
  } catch {
    return null;
  }
}

export async function dvkDelete(slot: number) {
  const { invoke } = await tauri();
  await invoke("dvk_delete", { slot });
  cache.delete(slot);
}

/** Bestaand audiobestand (WAV/MP3/…) in een geheugen zetten. */
export async function dvkImport(slot: number, file: File) {
  const s = normalize(trimSilence(await decodeToMono48k(await file.arrayBuffer())));
  if (s.length === 0) throw new Error("Het bestand bevat alleen stilte.");
  if (s.length > 48000 * 30) throw new Error("Maximaal 30 seconden.");
  await dvkSave(slot, s);
  return s;
}

/** Opname starten (loopt tot dvkRecStop). Gebruikt dezelfde microfoon als Audio. */
export async function dvkRecStart(engine: EngineClient): Promise<string> {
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
  const { invoke } = await tauri();
  return invoke<{ recording: boolean; seconds: number; peak: number }>("dvk_rec_status");
}

/** Opname stoppen → 48 kHz mono, stilte weg, niveau gelijkgetrokken. */
export async function dvkRecStop(): Promise<Float32Array> {
  const { invoke } = await tauri();
  const buf = await invoke<ArrayBuffer>("dvk_rec_stop");
  const rate = new DataView(buf).getUint32(0, true);
  const raw = new Float32Array(buf.slice(4));
  const s = normalize(trimSilence(await resampleTo48k(raw, rate)));
  if (s.length === 0) throw new Error("Alleen stilte opgenomen. Te zacht, of verkeerde microfoon?");
  return s;
}

/** Geheugen uitzenden. */
export async function dvkPlay(engine: EngineClient, slot: number) {
  const s = await dvkLoad(slot);
  if (!s) return false;
  return playToAir(engine, s, { label: `F${slot}` });
}

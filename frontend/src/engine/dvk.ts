// Spraakgeheugen (DVK): opnemen via de microfoon van de engine, bewaren als WAV
// in <install>/data/dvk, en uitzenden via playToAir.

import type { EngineClient } from "./client";
import { decodeToMono48k, encodeWav, normalize, playToAir, trimSilence } from "./txaudio";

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

/**
 * Opnemen via de microfoon die in BoltStation is ingesteld (de engine neemt op).
 * Duur 3, 5 of 10 s; stilte aan begin en eind wordt weggeknipt.
 */
export async function dvkRecord(engine: EngineClient, durationMs: 3000 | 5000 | 10000, onProgress?: (f: number) => void): Promise<Float32Array> {
  const base = engine.baseUrl;
  const r = await fetch(`${base}/api/display/waveform/capture?mic=true&durationMs=${durationMs}`, { method: "POST" });
  const meta = await r.json().catch(() => null);
  if (!r.ok) throw new Error(meta?.error ?? `opnemen mislukt (HTTP ${r.status})`);
  const id = meta.id as string;
  const t0 = Date.now();
  for (;;) {
    await new Promise((res) => setTimeout(res, 200));
    onProgress?.(Math.min(1, (Date.now() - t0) / durationMs));
    const st = await fetch(`${base}/api/display/waveform/capture/${id}`).then((x) => x.json());
    if (st.status === "complete") break;
    if (st.status !== "capturing") throw new Error(st.error ?? `opname: ${st.status}`);
    if (Date.now() - t0 > durationMs + 5000) throw new Error("Geen microfoongeluid ontvangen. Staat de microfoon goed in Audio?");
  }
  const bytes = await fetch(`${base}/api/display/waveform/capture/${id}/samples`).then((x) => x.arrayBuffer());
  const raw = new Float32Array(bytes);
  const s = normalize(trimSilence(raw));
  if (s.length === 0) throw new Error("Alleen stilte opgenomen. Te zacht, of verkeerde microfoon?");
  return s;
}

/** Geheugen uitzenden. */
export async function dvkPlay(engine: EngineClient, slot: number) {
  const s = await dvkLoad(slot);
  if (!s) return false;
  return playToAir(engine, s, { label: `F${slot}` });
}

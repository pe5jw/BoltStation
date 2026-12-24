// Vertraging (latency) van spraak naar zender en van ontvanger naar luidspreker.
// De engine meet niet van begin tot eind, dus we tellen de stappen op uit wat de
// engine wel rapporteert: filters en hun taps (/api/station/dsp-diagnostics),
// de live wachtrij naar de radio, en de live buffer van de geluidskaart
// (/api/audio/native). Formules als in de engine (TxaVoiceLatencyModel).

import type { EngineClient, EngineState } from "./client";

export interface LatencyPart {
  label: string;
  ms: number;
  /** live gemeten (anders berekend uit de instellingen) */
  live?: boolean;
  /** wat je eraan kunt doen */
  tip?: string;
}
export interface LatencyReport {
  tx: LatencyPart[];
  rx: LatencyPart[];
  txMs: number;
  rxMs: number;
  /** wat MON er bovenop zet (buffer van de monitoruitgang) */
  monExtraMs: number;
  txDspRateHz: number;
}

const DSP = 512; // RXA/TXA-blok in de engine
const WINDOW_TAPS: Record<string, number> = {
  Soft: 1024, Normal: 2048, Sharp: 4096, Taps8192: 8192, Taps16384: 16384, Taps32768: 32768, Taps65536: 65536, Taps131072: 131072, Taps262144: 262144,
};
export const WINDOW_NAMES = ["Soft", "Normal", "Sharp", "Taps8192"] as const;
const windowName = (w: unknown) =>
  typeof w === "number" ? (Object.keys(WINDOW_TAPS)[w] ?? "Normal") : typeof w === "string" ? w : "Sharp";
export const tapsOf = (w: unknown) => WINDOW_TAPS[windowName(w)] ?? 4096;
/** Zoals ResolveBandpassNc: minstens één blok, afgerond op hele blokken. */
const nc = (taps: number) => Math.ceil(Math.max(taps, DSP) / DSP) * DSP;
const linMs = (taps: number, rate: number) => ((nc(taps) - 1) * 1000) / (2 * rate);

interface Diag {
  activeTx?: { dspRateHz?: number; transportBacklogMs?: number | null };
  activeRx?: { dspRateHz?: number };
}
interface NativeAudio {
  backend?: string;
  asio?: { bufferFrames?: number; inputLatencyFrames?: number; outputLatencyFrames?: number; sampleRate?: number } | null;
  diagnostics?: { ringDepthSamples?: number; prebufferSamples?: number; sampleRateHz?: number; outputEnabled?: boolean } | null;
}

export function computeLatency(s: EngineState, diag: Diag | null, audio: NativeAudio | null): LatencyReport {
  const st = s as EngineState & Record<string, unknown>;
  const txRate = diag?.activeTx?.dspRateHz || 48_000;
  const asio = audio?.backend === "asio" ? audio.asio : null;
  const asioRate = asio?.sampleRate || 48_000;

  // ── zenden ──
  const tx: LatencyPart[] = [];
  const micMs = asio?.bufferFrames ? (((asio.inputLatencyFrames || asio.bufferFrames) * 1000) / asioRate) : 20;
  tx.push({ label: "microfoon (opnameblok)", ms: micMs, live: !!asio, tip: asio ? "kleinere ASIO-buffer" : "vaste blokken van 20 ms" });
  const backlog = diag?.activeTx?.transportBacklogMs;
  tx.push({ label: "wachtrij naar de radio", ms: backlog ?? 10, live: backlog != null, tip: "houdt de engine zelf laag (spreekpauzes worden ingekort)" });
  const lev = (st.txLeveling ?? {}) as { compressorEnabled?: boolean; cessbEnabled?: boolean };
  const txTaps = tapsOf(st.txFilterWindow);
  if ((st.txFilterPhase ?? "Linear") === "Linear") {
    const stages = 1 + (lev.compressorEnabled ? 1 : 0) + (lev.compressorEnabled && lev.cessbEnabled ? 1 : 0);
    tx.push({
      label: stages > 1 ? `TX-filter lineair, ${txTaps} taps × ${stages} (compressor${stages > 2 ? " + CESSB" : ""})` : `TX-filter lineair, ${txTaps} taps`,
      ms: stages * linMs(txTaps, txRate),
      tip: "minimale fase, of minder taps",
    });
  } else {
    tx.push({ label: "TX-filter minimale fase", ms: (2 * DSP * 1000) / txRate });
  }
  const cfc = st.cfc as { enabled?: boolean; fftSize?: number } | null | undefined;
  if (cfc?.enabled) {
    const f = cfc.fftSize ?? 16384;
    tx.push({ label: `CFC (FFT ${f})`, ms: ((f - DSP) * 1000) / txRate, tip: f > 4096 ? "kleinere CFC-FFT (4096)" : undefined });
  }
  const dexp = st.dexp as { enabled?: boolean; lookAheadEnabled?: boolean; lookAheadMs?: number } | null | undefined;
  if (dexp?.enabled && dexp.lookAheadEnabled) tx.push({ label: "DEXP vooruitkijken", ms: dexp.lookAheadMs ?? 60, tip: "vooruitkijken uit of korter" });
  tx.push({ label: "vaste verwerking (WDSP, resamplers, ALC)", ms: 25 });

  // ── ontvangen ──
  const rx: LatencyPart[] = [];
  rx.push({ label: "verwerking in blokken (radio → DSP)", ms: 17 + (DSP * 1000) / 48_000 });
  const rxTaps = tapsOf(st.rxFilterWindow);
  if ((st.rxFilterPhase ?? "Linear") === "Linear") rx.push({ label: `RX-filter lineair, ${rxTaps} taps`, ms: linMs(rxTaps, 48_000), tip: "minimale fase, of minder taps" });
  else rx.push({ label: "RX-filter minimale fase", ms: (DSP * 1000) / 48_000 });
  const d = audio?.diagnostics;
  const sinkRate = d?.sampleRateHz || 48_000;
  if (d && d.outputEnabled !== false && d.ringDepthSamples != null) {
    rx.push({ label: "buffer geluidskaart", ms: (d.ringDepthSamples * 1000) / sinkRate, live: true, tip: "vaste reserve in de engine tegen haperen (90 ms)" });
  } else {
    rx.push({ label: "buffer geluidskaart (geschat)", ms: 90 });
  }
  rx.push({
    label: asio ? "ASIO-uitgang" : "geluidskaart zelf",
    ms: asio?.bufferFrames ? ((asio.outputLatencyFrames || asio.bufferFrames) * 1000) / asioRate : 10,
    live: !!asio,
  });

  const sum = (p: LatencyPart[]) => p.reduce((a, b) => a + b.ms, 0);
  return { tx, rx, txMs: sum(tx), rxMs: sum(rx), monExtraMs: 25, txDspRateHz: txRate };
}

export async function fetchLatency(e: EngineClient): Promise<LatencyReport | null> {
  const s = e.state.get();
  if (!s) return null;
  const [diag, audio] = await Promise.all([
    e.get<Diag>("/api/station/dsp-diagnostics").catch(() => null),
    e.get<NativeAudio>("/api/audio/native").catch(() => null),
  ]);
  return computeLatency(s, diag, audio);
}

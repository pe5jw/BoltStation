// Macro's starten vanuit externe software (engine-patch 13): de CAT-server van de
// engine zet PB/KY/BSxx-commando's in een wachtrij; het TRX-venster van de
// desktop-app leest die en voert ze uit met dezelfde functies als de F-toetsen.

import { type EngineClient, isTauri, Signal } from "./client";
import { abortCw, getDxCall, sendCw, sendMacro } from "./cw";
import { dvkLoad } from "./dvk";
import { decodeToMono48k, playToAir } from "./txaudio";
import { stopAllTx } from "./fkeys";
import { loadRttyMacros, sendRtty } from "./rtty";
import { expandStation, loadStation, station } from "./station";

export interface CatMacro {
  seq: number;
  kind: string;
  arg: string;
  atMs: number;
}

/** De laatst uitgevoerde macro (voor Instellingen → Koppelingen). */
export const lastCatMacro = new Signal<{ m: CatMacro; ok: boolean; note?: string } | null>(null);

async function run(engine: EngineClient, m: CatMacro) {
  const n = Number(m.arg);
  switch (m.kind) {
    case "dvk": {
      const s = await dvkLoad(n);
      if (!s) throw new Error(`spraakgeheugen F${n} is leeg`);
      // niet wachten tot het klaar is: een stop-opdracht moet er meteen door kunnen
      void playToAir(engine, s, { label: `F${n}` });
      return;
    }
    case "voice": {
      // spraakmacro van Not1MM: <data>/not1mm/voice-out/<naam>.wav (engine-patch 15)
      const { invoke } = await import("@tauri-apps/api/core");
      const buf = await invoke<ArrayBuffer>("not1mm_voice_load", { name: m.arg });
      const s = await decodeToMono48k(buf);
      void playToAir(engine, s, { label: "Not1MM" });
      return;
    }
    case "stop":
      stopAllTx(engine);
      void engine.setMox(false);
      return;
    case "cw":
      await abortCw(engine).catch(() => {});
      return sendCw(engine, m.arg);
    case "cwmacro":
      return sendMacro(engine, n - 1);
    case "rtty":
    case "rttymacro": {
      let text = m.arg;
      if (m.kind === "rttymacro") {
        text = loadRttyMacros()[n - 1] ?? "";
        if (!text.trim()) throw new Error(`RTTY-macro ${n} is leeg`);
        const st = station.get().callsign ? station.get() : await loadStation(engine);
        text = expandStation(text, st, getDxCall());
      }
      void sendRtty(engine, `\n${text.toUpperCase()} \n`);
      return;
    }
  }
}

/** Alleen in de desktop-app (anders zou ook een browser met webtoegang ze uitvoeren). */
export function startCatMacros(engine: EngineClient) {
  if (!isTauri()) return () => {};
  let seq = -1; // -1: eerst de huidige stand ophalen, oude opdrachten niet uitvoeren
  let busy = false;
  let stopped = false;
  const poll = async () => {
    if (busy || stopped || engine.link.get() !== "online") return;
    busy = true;
    try {
      const r = await engine.get<{ seq: number; items: CatMacro[] }>(`/api/boltstation/macros?after=${Math.max(0, seq)}`);
      if (seq < 0 || r.seq < seq) {
        // eerste keer, of de engine is herstart
        seq = r.seq;
        return;
      }
      for (const m of r.items) {
        seq = Math.max(seq, m.seq);
        if (Date.now() - m.atMs > 10_000) continue; // te oud (pc sliep?)
        try {
          await run(engine, m);
          lastCatMacro.set({ m, ok: true });
        } catch (e) {
          lastCatMacro.set({ m, ok: false, note: String((e as Error).message ?? e) });
        }
      }
    } catch {
      /* engine zonder patch 13, of even onbereikbaar */
    } finally {
      busy = false;
    }
  };
  const t = window.setInterval(() => void poll(), 120);
  return () => {
    stopped = true;
    window.clearInterval(t);
  };
}

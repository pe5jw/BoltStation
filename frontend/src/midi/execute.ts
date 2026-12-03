// Voert MIDI-acties uit (event "midi-action" van de desktop-shell).
// Draait alleen in het TRX-venster, zodat elke actie precies één keer gebeurt.

import { AGC_MODES, MODES, type EngineClient, type RxMode } from "../engine/client";
import { BANDS, cycleStep, nextBand, tuneStep } from "../engine/tuning";
import { MIDI_ACTIONS, type MidiActionEvent, type MidiConfig } from "./actions";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Draaiknop/schuif 0–127 → waarde in [lo, hi]. */
const scale = (v: number, lo: number, hi: number) => Math.round(lo + (v / 127) * (hi - lo));

interface Level {
  min: number;
  max: number;
  get: (e: EngineClient) => number;
  set: (e: EngineClient, v: number) => unknown;
}

// Acties met een waarde: encoder = ±1 per klik, draaiknop/schuif = de stand van de knop.
const LEVELS: Record<string, Level> = {
  af: { min: -20, max: 50, get: (e) => e.state.get()?.rxAfGainDb ?? 0, set: (e, v) => e.setAfGain(v) },
  drive: { min: 0, max: 100, get: (e) => e.state.get()?.drivePct ?? 0, set: (e, v) => e.setDrive(v) },
  mic: { min: -40, max: 40, get: (e) => e.state.get()?.micGainDb ?? 0, set: (e, v) => e.setMicGain(v) },
  agcTop: { min: 30, max: 120, get: (e) => e.state.get()?.agcTopDb ?? 90, set: (e, v) => e.setAgcTop(v) },
};

export class MidiExecutor {
  private muted = false;
  constructor(private engine: EngineClient, private config: () => MidiConfig | null) {}

  handle(ev: MidiActionEvent) {
    const e = this.engine;
    const s = e.state.get();
    if (!s || s.status !== "Connected") return;

    // ── waarden ──────────────────────────────────────────────────────────
    const level = LEVELS[ev.action];
    if (level) {
      const next = ev.event === "value" ? scale(ev.value, level.min, level.max) : level.get(e) + ev.steps;
      if (ev.event === "value" || ev.event === "turn") level.set(e, clamp(next, level.min, level.max));
      return;
    }
    if (ev.action === "vfo") {
      if (ev.event === "turn" || ev.event === "value") {
        const step = tuneStep.get();
        e.setVfo(Math.max(0, Math.round(s.vfoHz / step) * step + ev.steps * step));
      }
      return;
    }
    if (ev.action === "zoom") {
      if (ev.steps !== 0) e.setZoom(clamp((s.zoomLevel ?? 1) + Math.sign(ev.steps), 1, 16), s.vfoHz);
      return;
    }

    // ── PTT ──────────────────────────────────────────────────────────────
    if (ev.action === "ptt") {
      const hold = (this.config()?.pttMode ?? "hold") === "hold";
      if (hold) {
        if (ev.event === "press") e.setMox(true);
        else if (ev.event === "release") e.setMox(false);
      } else if (ev.event === "press") {
        e.setMox(!e.mox.get().mox);
      }
      return;
    }

    // ── knoppen; op een encoder: rechtsom = actie, linksom = tegenhanger ──
    if (ev.event === "release") return;
    if (ev.event === "turn" || ev.event === "value") {
      if (ev.steps === 0) return;
      const def = MIDI_ACTIONS.get(ev.action);
      const target = ev.steps > 0 ? ev.action : def?.opposite;
      if (!target) return;
      for (let i = 0; i < Math.min(Math.abs(ev.steps), 5); i++) this.button(target);
      return;
    }
    this.button(ev.action);
  }

  private button(action: string) {
    const e = this.engine;
    const s = e.state.get();
    if (!s) return;
    const [group, arg] = action.split(".");
    switch (group) {
      case "mox":
        e.setMox(!e.mox.get().mox);
        return;
      case "tune":
        e.setTun(!e.mox.get().tun);
        return;
      case "mute":
        this.muted = !this.muted;
        e.setMute(this.muted).then((r) => r && (this.muted = r.muted));
        return;
      case "leveler":
        e.setRxLeveler(!s.rxLevelerEnabled);
        return;
      case "step":
        cycleStep(arg === "prev" ? -1 : 1);
        return;
      case "band": {
        const b = arg === "up" || arg === "down" ? nextBand(s.vfoHz, arg === "up" ? 1 : -1) : BANDS.find((x) => x.name === arg);
        if (b) e.setMode(b.mode).then(() => e.setVfo(b.hz));
        return;
      }
      case "mode": {
        if (arg === "next" || arg === "prev") {
          const i = MODES.indexOf(s.mode);
          e.setMode(MODES[(i + (arg === "next" ? 1 : -1) + MODES.length) % MODES.length]);
        } else {
          e.setMode(arg as RxMode);
        }
        return;
      }
      case "agc": {
        if (!s.agc) return;
        const i = AGC_MODES.indexOf(s.agc.mode);
        e.setAgc({ ...s.agc, mode: AGC_MODES[(i + 1) % AGC_MODES.length] });
        return;
      }
      case "zoom":
        e.setZoom(clamp((s.zoomLevel ?? 1) + (arg === "in" ? 1 : -1), 1, 16), s.vfoHz);
        return;
    }
  }

  /** Bij openen: huidige mute-stand van de engine overnemen. */
  syncMute() {
    this.engine.getMute().then((m) => (this.muted = m.muted)).catch(() => {});
  }
}

/** In het TRX-venster: luisteren naar MIDI-acties van de shell. */
export async function startMidi(engine: EngineClient): Promise<() => void> {
  if (!("__TAURI_INTERNALS__" in window)) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  const { invoke } = await import("@tauri-apps/api/core");
  let config: MidiConfig | null = await invoke<MidiConfig>("midi_config").catch(() => null);
  const exec = new MidiExecutor(engine, () => config);
  exec.syncMute();
  const offs = await Promise.all([
    listen<MidiActionEvent>("midi-action", (ev) => exec.handle(ev.payload)),
    listen("midi-config", async () => {
      config = await invoke<MidiConfig>("midi_config").catch(() => config);
    }),
  ]);
  return () => offs.forEach((off) => off());
}

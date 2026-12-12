// Voert MIDI-acties uit (event "midi-action" van de desktop-shell).
// Draait alleen in het TRX-venster, zodat elke actie precies één keer gebeurt.

import { AGC_MODES, MODES, type EngineClient, type NbMode, type NrMode, type RxMode } from "../engine/client";
import { dvkPlay } from "../engine/dvk";
import { splitOffset } from "../panels/Split";
import { fireFkey, stopAllTx } from "../engine/fkeys";
import { stopTxAudio } from "../engine/txaudio";
import { abortCw, cachedWpm, getCwSettings, sendMacro, setCwSettings } from "../engine/cw";
import { rememberRecalled, saveCurrent, stepMemory, suggestName } from "../engine/memories";
import { BANDS, currentStep, cycleStep, nextBand } from "../engine/tuning";
import { MIDI_ACTIONS, type MidiActionEvent } from "./actions";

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
  cwWpm: { min: 5, max: 50, get: () => cachedWpm, set: (e, v) => void setCwSettings(e, { wpm: v }).catch(() => {}) },
  nbThr: { min: 0, max: 100, get: (e) => e.state.get()?.nr?.nbThreshold ?? 20, set: (e, v) => e.setNr({ nbThreshold: v }) },
  lna: { min: -12, max: 19, get: (e) => 19 - (e.state.get()?.attenDb ?? 0), set: (e, v) => e.setAtten(19 - v) },
  agcTop: { min: 30, max: 120, get: (e) => e.state.get()?.agcTopDb ?? 90, set: (e, v) => e.setAgcTop(v) },
};

export class MidiExecutor {
  private muted = false;
  constructor(private engine: EngineClient) {}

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
        const step = currentStep();
        e.setVfo(Math.max(0, Math.round(s.vfoHz / step) * step + ev.steps * step));
      }
      return;
    }
    if (ev.action === "splitTx") {
      if ((ev.event === "turn" || ev.event === "value") && s.splitEnabled) {
        const step = currentStep();
        const tx = s.splitTxHz || s.vfoHz;
        void e.setSplitTx(Math.max(0, Math.round(tx / step) * step + ev.steps * step));
      }
      return;
    }
    if (ev.action === "zoom") {
      if (ev.steps !== 0) e.setZoom(clamp((s.zoomLevel ?? 1) + Math.sign(ev.steps), 1, 16), s.vfoHz);
      return;
    }

    // ── PTT (de shell past de modus vasthouden/aan-uit al toe) ─────────────
    if (ev.action === "ptt") {
      if (ev.event === "on") e.setMox(true);
      else if (ev.event === "off") e.setMox(false);
      else if (ev.event === "toggle") e.setMox(!e.mox.get().mox);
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
      case "nr": {
        const cur = s.nr?.nrMode ?? "Off";
        if (arg === "next") {
          const order: NrMode[] = ["Off", "Anr", "Emnr", "Sbnr"];
          e.setNr({ nrMode: order[(order.indexOf(cur) + 1) % order.length] });
        } else if (arg === "off") e.setNr({ nrMode: "Off" });
        else e.setNr({ nrMode: cur === arg ? "Off" : (arg as NrMode) });
        return;
      }
      case "nb": {
        const order: NbMode[] = ["Off", "Nb1", "Nb2"];
        e.setNr({ nbMode: order[(order.indexOf(s.nr?.nbMode ?? "Off") + 1) % order.length] });
        return;
      }
      case "anf":
        e.setNr({ anfEnabled: !s.nr?.anfEnabled });
        return;
      case "notch": {
        const list = e.notches.get();
        const on = !list.some((n) => n.active);
        e.setNotches(list.map((n) => ({ ...n, active: on })));
        return;
      }
      case "cw":
        if (arg === "stop") void abortCw(e).catch(() => {});
        else void sendMacro(e, Number(arg.slice(1))).catch(() => {});
        return;
      case "fkey":
        if (arg === "stop") stopAllTx(e);
        else void fireFkey(e, Number(arg)).catch(() => {});
        return;
      case "dvk":
        if (arg === "stop") stopTxAudio();
        else void dvkPlay(e, Number(arg)).catch(() => {});
        return;
      case "mem":
        if (arg === "save") {
          void saveCurrent(e, suggestName(s.vfoHz, s.mode), null).then((m) => rememberRecalled(m.id)).catch(() => {});
        } else void stepMemory(e, arg === "prev" ? -1 : 1).catch(() => {});
        return;
      case "split":
        void e.setSplit(!s.splitEnabled, !s.splitEnabled ? s.vfoHz + splitOffset(s.mode) : undefined);
        return;
      case "autoAtt":
        e.setAutoAtt(!s.autoAttEnabled);
        return;
      case "snb":
        e.setNr({ snbEnabled: !s.nr?.snbEnabled });
        return;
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
  if (!("__TAURI_INTERNALS__" in window)) {
    // browser (webtoegang): Web MIDI
    const { startWebMidi, webMidiListen, webMidiSupported } = await import("./webmidi");
    if (!webMidiSupported()) return () => {};
    const exec = new MidiExecutor(engine);
    exec.syncMute();
    void getCwSettings(engine).catch(() => {});
    const off = webMidiListen("midi-action", (p) => exec.handle(p as MidiActionEvent));
    await startWebMidi(engine);
    return off;
  }
  const { listen } = await import("@tauri-apps/api/event");
  const exec = new MidiExecutor(engine);
  exec.syncMute();
  void getCwSettings(engine).catch(() => {}); // CW-snelheid vooraf kennen voor de draaiknop
  return listen<MidiActionEvent>("midi-action", (ev) => exec.handle(ev.payload));
}

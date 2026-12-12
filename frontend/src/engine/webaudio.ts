// Luisteren in de browser (webtoegang): RX-audio van de engine via een AudioWorklet.

import { type EngineClient, Signal } from "./client";
import { loadCodec } from "./opus";

export interface RxPlayerStatus {
  on: boolean;
  fillMs: number;
  targetMs: number;
  underruns: number;
  /** tijdens zenden: RX in de wacht */
  hold?: boolean;
  error: string | null;
}

const VOL_KEY = "boltstation.webVolume";

class RxPlayer {
  readonly status = new Signal<RxPlayerStatus>({ on: false, fillMs: 0, targetMs: 0, underruns: 0, error: null });
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private gain: GainNode | null = null;
  private off: (() => void) | null = null;
  private offLimits: (() => void) | null = null;
  volume = Math.min(1, Math.max(0, Number(localStorage.getItem(VOL_KEY) ?? "0.8")));

  /** Moet vanuit een klik worden aangeroepen (browsers starten audio pas na een gebaar). */
  async start(engine: EngineClient) {
    if (this.ctx) return;
    try {
      const ctx = new AudioContext({ latencyHint: "interactive", sampleRate: 48_000 });
      this.ctx = ctx;
      await ctx.audioWorklet.addModule(new URL("rx-worklet.js", document.baseURI).href);
      const node = new AudioWorkletNode(ctx, "bs-rx", { numberOfInputs: 0, outputChannelCount: [2] });
      const gain = ctx.createGain();
      gain.gain.value = this.volume;
      node.connect(gain).connect(ctx.destination);
      const sendLimits = () => node.port.postMessage({ type: "limits", minMs: loadCodec().rx.bufferMs, maxMs: 400 });
      sendLimits();
      window.addEventListener("boltstation-webcodec", sendLimits);
      // zenden: RX-speler in de wacht; na loslaten meteen weer op de kleinste buffer
      let keyed = engine.mox.get().mox;
      const offMox = engine.mox.subscribe(() => {
        const k = engine.mox.get().mox;
        if (k === keyed) return;
        keyed = k;
        node.port.postMessage({ type: "hold", on: k });
      });
      this.offLimits = () => {
        window.removeEventListener("boltstation-webcodec", sendLimits);
        offMox();
      };
      node.port.onmessage = (e) => this.status.set({ ...this.status.get(), ...e.data, on: true });
      this.node = node;
      this.gain = gain;
      await ctx.resume();
      this.off = engine.onRxAudio((s, rate) => {
        const copy = s.slice();
        node.port.postMessage({ type: "pcm", data: copy, rate }, [copy.buffer]);
      });
      this.status.set({ on: true, fillMs: 0, targetMs: 60, underruns: 0, error: null });
    } catch (e) {
      this.stop();
      this.status.set({ ...this.status.get(), on: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  stop() {
    this.offLimits?.();
    this.offLimits = null;
    this.off?.();
    this.off = null;
    this.node?.disconnect();
    this.node = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.status.set({ ...this.status.get(), on: false, fillMs: 0 });
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.gain) this.gain.gain.value = v;
    try {
      localStorage.setItem(VOL_KEY, String(v));
    } catch {
      /* niet erg */
    }
  }
}

export const rxPlayer = new RxPlayer();

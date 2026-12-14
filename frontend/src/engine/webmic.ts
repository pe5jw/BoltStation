// Webtoegang: microfoon van de browser naar de zender. Alleen audio versturen
// terwijl de zender aan staat (MOX/PTT). Opus (0xB2) als dat aan staat en de browser
// het kan, anders gewone PCM-blokken (0x20), net als het spraakgeheugen.

import { type EngineClient, Signal } from "./client";
import { loadCodec, OpusMicEncoder } from "./opus";

import { T } from "../i18n";
export interface WebMicStatus {
  armed: boolean;
  /** piek van het laatste blok, 0…1 */
  level: number;
  sending: boolean;
  codec: "opus" | "pcm" | null;
  error: string | null;
}

const GAIN_KEY = "boltstation.webMicGain";

class WebMic {
  readonly status = new Signal<WebMicStatus>({ armed: false, level: 0, sending: false, codec: null, error: null });
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private enc: OpusMicEncoder | null = null;
  private offCodec: (() => void) | null = null;
  gainDb = Number(localStorage.getItem(GAIN_KEY) ?? "0") || 0;

  async arm(engine: EngineClient) {
    if (this.ctx) return;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(T("microfoon alleen via https (webtoegang) beschikbaar"));
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.stream = stream;
      const ctx = new AudioContext({ latencyHint: "interactive", sampleRate: 48_000 });
      this.ctx = ctx;
      await ctx.audioWorklet.addModule(new URL("mic-worklet.js", document.baseURI).href);
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, "bs-mic", { numberOfOutputs: 0 });
      node.port.postMessage({ type: "gain", value: Math.pow(10, this.gainDb / 20) });
      src.connect(node);
      this.node = node;
      await ctx.resume();
      await this.setupCodec(engine);
      const onCodec = () => void this.setupCodec(engine);
      window.addEventListener("boltstation-webcodec", onCodec);
      this.offCodec = () => window.removeEventListener("boltstation-webcodec", onCodec);
      let lastUi = 0;
      node.port.onmessage = (e) => {
        const pcm = e.data.pcm as Float32Array;
        const keyed = engine.mox.get().mox;
        if (keyed) {
          if (this.enc) this.enc.push(pcm);
          else engine.sendMicPcm(pcm);
        }
        const now = performance.now();
        if (now - lastUi > 100 || keyed !== this.status.get().sending) {
          lastUi = now;
          this.status.set({ ...this.status.get(), level: e.data.peak, sending: keyed });
        }
      };
      this.status.set({ ...this.status.get(), armed: true, error: null });
    } catch (e) {
      this.disarm();
      this.status.set({ ...this.status.get(), armed: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  private async setupCodec(engine: EngineClient) {
    this.enc?.close();
    this.enc = null;
    const c = loadCodec().tx;
    if (c.opus && (await OpusMicEncoder.supported(c))) {
      this.enc = new OpusMicEncoder(c, (p) => {
        const b = new Uint8Array(1 + p.length);
        b[0] = 0xb2;
        b.set(p, 1);
        engine.sendBinary(b);
      });
      this.status.set({ ...this.status.get(), codec: "opus" });
    } else this.status.set({ ...this.status.get(), codec: "pcm" });
  }

  disarm() {
    this.offCodec?.();
    this.offCodec = null;
    this.enc?.close();
    this.enc = null;
    this.node?.disconnect();
    this.node = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.status.set({ armed: false, level: 0, sending: false, codec: null, error: this.status.get().error });
  }

  setGainDb(db: number) {
    this.gainDb = db;
    this.node?.port.postMessage({ type: "gain", value: Math.pow(10, db / 20) });
    try {
      localStorage.setItem(GAIN_KEY, String(db));
    } catch {
      /* niet erg */
    }
  }
}

export const webMic = new WebMic();

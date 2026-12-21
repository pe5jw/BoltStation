// DeepRTTY in het venster: audio van de engine → omlaag naar 3200 Hz met het
// midden van mark en space op 800 Hz en mark laag, zoals het model het verwacht
// (main thread, licht) → worker (model). Zelfde vorm als de andere RTTY-decoders
// (push, level, onChar), zodat het Decoder-venster ze gewoon kan wisselen.
import { DownConverter } from "../deepcw/downconvert";
import { RttyDecoder, tones, type RttySettings } from "../rtty";
import meta from "./model.json";
import { lowPower } from "../lowpower";
import type { DeepRttyChar } from "./core";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "./model.bin?url";

// Model en WebAssembly één keer per venster ophalen (in het venster zelf: een worker
// kan in de Linux-app niet bij de bestanden van de app).
let files: Promise<[ArrayBuffer, ArrayBuffer]> | null = null;
function loadFiles() {
  const get = async (u: string) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
    return r.arrayBuffer();
  };
  files ??= Promise.all([get(modelUrl), get(wasmUrl)]);
  files.catch(() => (files = null));
  return files;
}

/** Kan het model dit signaal aan? (alleen 45,45 Bd en 170 Hz shift) */
export function deepRttySupported(s: RttySettings) {
  return Math.abs(s.baud - meta.rtty_baud) < 0.5 && Math.abs(s.shiftHz - meta.rtty_shift_hz) <= 10;
}

export interface DeepRttyState {
  ready: boolean;
  error?: string;
}

export class DeepRttyDecoder {
  private worker: Worker;
  // ±220 Hz rond het midden: mark en space (±85 Hz) met hun zijbanden; het model kijkt ±150 Hz
  private dc = new DownConverter(220);
  private batch: Float32Array[] = [];
  private batchLen = 0;
  private key = "";
  // alleen voor de afstembalken en de kwaliteit (geen tekst)
  private meter: RttyDecoder;
  level = { mark: 0, space: 0, quality: 0 };

  constructor(
    private settings: () => RttySettings,
    private engineMode: () => string | undefined,
    onChar: (c: DeepRttyChar) => void,
    onState: (s: DeepRttyState) => void = () => {},
  ) {
    this.meter = new RttyDecoder(settings, engineMode, () => {});
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === "chars") for (const c of m.chars as DeepRttyChar[]) onChar(c);
      else if (m.type === "ready") onState({ ready: true });
      else if (m.type === "error") onState({ ready: false, error: m.error });
    };
    this.worker.onerror = (e) => onState({ ready: false, error: e.message || "worker-fout" });
    loadFiles().then(
      ([model, wasm]) => {
        // kopieën: de buffers worden overgedragen en zijn daarna in dit venster leeg
        const m = model.slice(0);
        const w = wasm.slice(0);
        this.worker.postMessage({ type: "init", model: m, wasm: w }, [m, w]);
      },
      (e) => onState({ ready: false, error: `model laden: ${String(e?.message ?? e)}` }),
    );
    // zuinige stand: een venster per 2 s (half zoveel rekenwerk, tekst ~1 s later)
    this.worker.postMessage({ type: "hop", seconds: lowPower() ? 2 : 1 });
  }

  private setup() {
    const t = tones(this.settings(), this.engineMode());
    const key = `${t.mark}|${t.space}`;
    if (key === this.key) return;
    const first = this.key === "";
    this.key = key;
    this.dc.setTone((t.mark + t.space) / 2);
    // het model wil mark laag; staat mark in de audio hoog, dan spiegelen
    this.dc.setFlip(t.mark > t.space);
    if (!first) this.reset();
  }

  push(samples: Float32Array, rate: number) {
    this.setup();
    this.meter.push(samples, rate);
    this.level = this.meter.level;
    const y = this.dc.process(samples, rate);
    if (y.length === 0) return;
    this.batch.push(y);
    this.batchLen += y.length;
    // ~0,25 s per bericht naar de worker
    if (this.batchLen >= 800) {
      const all = new Float32Array(this.batchLen);
      let o = 0;
      for (const b of this.batch) {
        all.set(b, o);
        o += b.length;
      }
      this.batch = [];
      this.batchLen = 0;
      this.worker.postMessage({ type: "audio", samples: all }, [all.buffer]);
    }
  }

  reset() {
    this.batch = [];
    this.batchLen = 0;
    this.worker.postMessage({ type: "reset" });
  }

  stop() {
    this.worker.terminate();
  }
}

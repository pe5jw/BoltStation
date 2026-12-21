// Web Worker: DeepRTTY-inferentie (ONNX via WebAssembly, één thread) buiten het
// venster, zodat de interface en de audio niet haperen.
import * as ort from "onnxruntime-web/wasm";
import meta from "./model.json";
import { DeepRttyStream, type DeepRttyMeta } from "./core";

type In =
  | { type: "init"; model: ArrayBuffer; wasm: ArrayBuffer }
  | { type: "audio"; samples: Float32Array }
  | { type: "reset" }
  | { type: "hop"; seconds: number };

let stream: DeepRttyStream | null = null;
let busy = false;
let queue: Float32Array[] = [];
let hopSeconds = 1;

// Het venster haalt model en WebAssembly op en stuurt ze mee: in WebKitGTK (Linux-app)
// kan een worker geen bestanden uit de app (tauri://) ophalen.
let resolveInit: (v: { model: ArrayBuffer; wasm: ArrayBuffer }) => void;
const initData = new Promise<{ model: ArrayBuffer; wasm: ArrayBuffer }>((r) => (resolveInit = r));

async function init() {
  const { model: buf, wasm } = await initData;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = wasm;
  const session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  const m = meta as DeepRttyMeta;
  const run = async (spec: Float32Array, frames: number, bins: number) => {
    const out = await session.run({ [m.onnx_input_name]: new ort.Tensor("float32", spec, [1, 1, frames, bins]) });
    const t = out[m.onnx_output_name];
    return { data: t.data as Float32Array, frames: t.dims[1], classes: t.dims[2] };
  };
  return () => new DeepRttyStream(m, run, hopSeconds);
}

const ready = init().then(
  (make) => {
    stream = make();
    self.postMessage({ type: "ready" });
    return make;
  },
  (e) => {
    self.postMessage({ type: "error", error: String(e?.message ?? e) });
    return null;
  },
);

async function pump() {
  if (busy || !stream) return;
  busy = true;
  try {
    for (;;) {
      for (const q of queue) stream.push(q);
      queue = [];
      // trage pc: niet steeds verder achterop raken
      stream.skipBacklog();
      if (!stream.ready()) break;
      const chars = await stream.step();
      if (chars.length) self.postMessage({ type: "chars", chars });
    }
  } catch (e) {
    self.postMessage({ type: "error", error: String((e as Error)?.message ?? e) });
  } finally {
    busy = false;
  }
}

self.onmessage = async (ev: MessageEvent<In>) => {
  if (ev.data.type === "init") {
    resolveInit({ model: ev.data.model, wasm: ev.data.wasm });
    return;
  }
  const make = await ready;
  if (!make) return;
  if (ev.data.type === "hop") {
    if (ev.data.seconds === hopSeconds) return;
    hopSeconds = ev.data.seconds;
    queue = [];
    stream = make();
    return;
  }
  if (ev.data.type === "reset") {
    queue = [];
    stream = make();
    return;
  }
  queue.push(ev.data.samples);
  void pump();
};

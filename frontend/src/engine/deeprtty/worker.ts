// Web Worker: DeepRTTY-inferentie (ONNX via WebAssembly, één thread) buiten het
// venster, zodat de interface en de audio niet haperen.
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "./model.bin?url";
import meta from "./model.json";
import { DeepRttyStream, type DeepRttyMeta } from "./core";

type In = { type: "audio"; samples: Float32Array } | { type: "reset" } | { type: "hop"; seconds: number };

let stream: DeepRttyStream | null = null;
let busy = false;
let queue: Float32Array[] = [];
let hopSeconds = 1;

async function init() {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };
  const buf = await (await fetch(new URL(modelUrl, self.location.href))).arrayBuffer();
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

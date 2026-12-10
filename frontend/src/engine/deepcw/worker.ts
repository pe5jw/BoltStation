// Web Worker: DeepCW-inferentie (ONNX via WebAssembly, één thread) buiten het
// venster, zodat de interface en de audio niet haperen.
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "./model_narrow.bin?url";
import meta from "./model_narrow.json";
import { DeepCwStream, type DeepCwMeta } from "./core";

type In = { type: "audio"; samples: Float32Array } | { type: "reset" };

let stream: DeepCwStream | null = null;
let busy = false;
let queue: Float32Array[] = [];

async function init() {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };
  const buf = await (await fetch(new URL(modelUrl, self.location.href))).arrayBuffer();
  const session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });
  const m = meta as DeepCwMeta;
  const run = async (spec: Float32Array, frames: number, bins: number) => {
    const out = await session.run({ [m.onnx_input_name]: new ort.Tensor("float32", spec, [1, 1, frames, bins]) });
    const t = out[m.onnx_output_name];
    return { data: t.data as Float32Array, frames: t.dims[1] };
  };
  return () => new DeepCwStream(m, run);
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
    while (queue.length) {
      const chunk = queue.shift()!;
      stream.push(chunk);
      if (stream.ready()) {
        const r = await stream.step();
        self.postMessage({ type: "text", ...r });
      }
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
  if (ev.data.type === "reset") {
    queue = [];
    stream = make();
    return;
  }
  queue.push(ev.data.samples);
  // niet achterop raken: meer dan ~6 s in de rij = oudste weg
  let total = queue.reduce((s, q) => s + q.length, 0);
  while (total > 3200 * 6 && queue.length > 1) total -= queue.shift()!.length;
  void pump();
};

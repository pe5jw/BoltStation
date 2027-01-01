// Golden tests voor de decoders: vaste audio erin (nagemaakt, met vaste ruis), vaste tekst of
// vast beeld eruit. De ruis ligt net onder wat de decoder nu aankan; wordt een test rood, dan is de
// ontvangst slechter geworden. Ruis 1 = evenveel als het signaal, over de hele band van 24 kHz; in
// 2500 Hz is dat 10 dB gunstiger.
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web/wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { DeepCwStream, type DeepCwMeta } from "../src/engine/deepcw/core";
import { DownConverter } from "../src/engine/deepcw/downconvert";
import cwMeta from "../src/engine/deepcw/model_narrow.json";
import { DeepRttyStream, type DeepRttyMeta } from "../src/engine/deeprtty/core";
import rttyMeta from "../src/engine/deeprtty/model.json";
import { HELL_MODES, hellLoopback } from "../src/engine/hell";
import { PSK_MODES, pskLoopback } from "../src/engine/psk";
import { DEFAULT_RTTY, modulate, RttyDecoder } from "../src/engine/rtty";
import { SmartRttyDecoder } from "../src/engine/rttysmart";
import { addNoise, rng } from "../src/engine/sigsynth";
import { SSTV_MODES, sstvLoopback } from "../src/engine/sstv";

const RATE = 48000;
const TEXT = "CQ TEST DE PE5JW PE5JW K 599 001 TU";

const blocks = function* (audio: Float32Array, size = 960) {
  for (let i = 0; i < audio.length; i += size) yield audio.subarray(i, i + size);
};

describe("PSK", () => {
  const NOISE = { bpsk31: 6, bpsk63: 4, bpsk125: 3, qpsk31: 6 };
  it.each(PSK_MODES.map((m) => [m.id, m] as const))("%s met ruis en 3 Hz ernaast", (id, m) => {
    expect(pskLoopback("CQ CQ de PE5JW pse K", 1000, 3, NOISE[id], m)).toContain("CQ CQ de PE5JW pse K");
  });
});

describe("RTTY", () => {
  const settings = () => DEFAULT_RTTY;
  const mode = () => "DIGL";
  const audio = (noise: number) => addNoise(modulate(TEXT, DEFAULT_RTTY, "DIGL"), noise, rng(5));

  it("gewone decoder", () => {
    let out = "";
    const d = new RttyDecoder(settings, mode, (c) => (out += c));
    for (const b of blocks(audio(3))) d.push(b, RATE);
    expect(out).toContain(TEXT);
  });

  it("slimme decoder, met meer ruis", () => {
    let out = "";
    const d = new SmartRttyDecoder(settings, mode, (c) => (out += c.ch));
    for (const b of blocks(audio(4))) d.push(b, RATE);
    expect(out).toContain(TEXT);
  });
});

describe("Hell", () => {
  it.each(HELL_MODES.map((m) => m.id))("%s: de letters zijn leesbaar", (id) => {
    expect(hellLoopback(id, "CQ PE5JW", 0.6)).toBeLessThan(id === "x5" || id === "x9" ? 0.08 : 0.02);
  });
});

describe("SSTV", () => {
  it.each(SSTV_MODES.map((m) => m.id))("%s: modus herkend en beeld goed", (id) => {
    const r = sstvLoopback(id, 0.05);
    expect(r.mode).toBe(id);
    expect(r.err).toBeLessThan(7);
  });
});

/** Met de echte modellen, op dezelfde runtime als in de app. */
describe("neurale decoders", () => {
  const file = (path: string) => readFileSync(new URL(path, import.meta.url));
  const load = async (path: string) => ort.InferenceSession.create(new Uint8Array(file(path)), { executionProviders: ["wasm"] });

  beforeAll(() => {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmBinary = new Uint8Array(file("../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm")).buffer;
  });

  const MORSE: Record<string, string> = {
    C: "-.-.", D: "-..", E: ".", J: ".---", K: "-.-", P: ".--.", Q: "--.-", S: "...", T: "-", U: "..-", W: ".--",
    0: "-----", 1: ".----", 5: ".....", 9: "----.",
  };
  /** Seinen met 5 ms flanken en een seconde stilte aan beide kanten. */
  function cw(text: string, hz: number, wpm: number) {
    const dit = 1.2 / wpm;
    const on: [number, number][] = [];
    let t = 1;
    for (const ch of text) {
      if (ch === " ") t += 4 * dit;
      else {
        for (const e of MORSE[ch]) {
          const len = e === "-" ? 3 * dit : dit;
          on.push([t, t + len]);
          t += len + dit;
        }
        t += 2 * dit;
      }
    }
    const x = new Float32Array(Math.ceil((t + 4) * RATE));
    for (const [a, b] of on)
      for (let i = Math.floor(a * RATE); i < b * RATE; i++) {
        const s = i / RATE;
        x[i] = 0.5 * Math.min(1, Math.max(0, (s - a) / 0.005), Math.max(0, (b - s) / 0.005)) * Math.sin(2 * Math.PI * hz * s);
      }
    return x;
  }

  it("DeepCW: 28 wpm op 612 Hz, met ruis", async () => {
    const m = cwMeta as DeepCwMeta;
    const session = await load("../src/engine/deepcw/model_narrow.bin");
    const stream = new DeepCwStream(m, async (spec, frames, bins) => {
      const t = (await session.run({ [m.onnx_input_name]: new ort.Tensor("float32", spec, [1, 1, frames, bins]) }))[m.onnx_output_name];
      return { data: t.data as Float32Array, frames: t.dims[1] };
    });
    const dc = new DownConverter();
    dc.setTone(612);
    let out = "";
    let pending = "";
    for (const b of blocks(addNoise(cw(TEXT, 612, 28), 9, rng(5)))) {
      stream.push(dc.process(b, RATE));
      if (!stream.ready()) continue;
      const r = await stream.step();
      out += r.committed;
      pending = r.pending;
    }
    expect(out + pending).toContain(TEXT);
  });

  it("DeepRTTY: drie keer zoveel ruis als de slimme decoder", async () => {
    const m = rttyMeta as DeepRttyMeta;
    const session = await load("../src/engine/deeprtty/model.bin");
    const stream = new DeepRttyStream(m, async (spec, frames, bins) => {
      const t = (await session.run({ [m.onnx_input_name]: new ort.Tensor("float32", spec, [1, 1, frames, bins]) }))[m.onnx_output_name];
      return { data: t.data as Float32Array, frames: t.dims[1], classes: t.dims[2] };
    });
    const clean = modulate(TEXT, DEFAULT_RTTY, "DIGL");
    const padded = new Float32Array(clean.length + 9 * RATE);
    padded.set(clean, 3 * RATE);
    const dc = new DownConverter(220);
    dc.setTone(DEFAULT_RTTY.lowHz + DEFAULT_RTTY.shiftHz / 2);
    let out = "";
    for (const b of blocks(addNoise(padded, 12, rng(5)))) {
      stream.push(dc.process(b, RATE));
      while (stream.ready()) for (const c of await stream.step()) out += c.ch;
    }
    expect(out).toContain(TEXT);
  });
});

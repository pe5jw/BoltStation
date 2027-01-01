// golden/frames.json is gemaakt door de code van de engine zelf (tests/maak-frames). De waarden
// hieronder zijn die uit maak-frames/Program.cs.
import { describe, expect, it } from "vitest";
import golden from "./golden/frames.json";
import { audioStreamRequest, displayStreamRequest, isBypassed, MsgType, parseFrame } from "../src/engine/wire";
import { parseWisdomFrame } from "../src/engine/wisdom";

type Name = Exclude<keyof typeof golden, "verzoeken">;

function bytes(name: Name): ArrayBuffer {
  const hex = golden[name];
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(2 * i, 2 * i + 2), 16)).buffer;
}

describe("frames van de engine", () => {
  it("panadapter en waterval, ook boven 4 GHz", () => {
    expect(parseFrame(bytes("display"))).toEqual({
      kind: "display",
      f: {
        seq: 70000, rxId: 1, panValid: true, wfValid: true, width: 4, centerHz: 10_368_100_000, hzPerPixel: 46.875,
        pan: new Float32Array([-120.5, -100.25, -73, -130]),
        wf: new Float32Array([-121.5, -101.25, -74, -131]),
      },
    });
    expect(parseFrame(bytes("display-alleen-pan"))).toMatchObject({ f: { rxId: 0, panValid: true, wfValid: false, centerHz: 7_012_345 } });
  });

  it("S-meter van beide ontvangers", () => {
    expect(parseFrame(bytes("rx-meters"))).toEqual({
      kind: "rxMeters",
      f: { rxId: 0, signalPk: -73.5, signalAv: -75.25, adcPk: -20.5, adcAv: -22.25, agcGain: 61.5, signalMaxBin: -71.75 },
    });
    expect(parseFrame(bytes("rx-meters-tweede"))).toMatchObject({ kind: "rxMeters", f: { rxId: 2, signalPk: -83.5, signalMaxBin: -81.75 } });
  });

  it("zendmeters", () => {
    expect(parseFrame(bytes("tx-meters"))).toEqual({
      kind: "txMeters",
      f: {
        fwdWatts: 4.5, refWatts: 0.25, swr: 1.5, micPk: -3.5, lvlrGr: 6.5, cfcGr: 8.5, compPk: -9.5, alcPk: -0.5, alcGr: 2.5, outPk: -1.5,
      },
    });
    expect(isBypassed(-400)).toBe(true);
    expect(isBypassed(-130)).toBe(false);
  });

  it("PureSignal", () => {
    const fr = parseFrame(bytes("ps-meters"));
    expect(fr).toMatchObject({ kind: "psMeters", f: { feedback: 152.5, correctionDb: 1.25, calState: 4, correcting: true } });
    if (fr.kind === "psMeters") expect(fr.f.maxTxEnvelope).toBeCloseTo(0.2331, 6);
  });

  it("MOX en TUNE", () => {
    expect(parseFrame(bytes("mox-zenden"))).toEqual({ kind: "mox", f: { mox: true, tun: false } });
    expect(parseFrame(bytes("mox-tune"))).toEqual({ kind: "mox", f: { mox: false, tun: true } });
  });

  it("VFO", () => {
    expect(parseFrame(bytes("vfo"))).toEqual({ kind: "vfo", f: { receiver: 1, vfoHz: 10_368_123_456, radioLoHz: 10_368_100_000 } });
  });

  it("CW-tekst, met een teken van meer bytes", () => {
    expect(parseFrame(bytes("cw-tekst"))).toEqual({
      kind: "cwText",
      f: { text: "CQ é PE5JW", wpm: 28, snrDb: 14.5, confidence: 0.75, pitchHz: 612, locked: true, receiver: 1 },
    });
  });

  it("audio: van stereo alleen het eerste kanaal", () => {
    expect(parseFrame(bytes("audio-mono"))).toEqual({
      kind: "audio", f: { rxId: 0, rate: 48000, samples: new Float32Array([0.5, -0.25, 0.125]) },
    });
    expect(parseFrame(bytes("audio-stereo"))).toEqual({
      kind: "audio", f: { rxId: 1, rate: 12000, samples: new Float32Array([0.5, 0.25]) },
    });
  });

  it("voortgang van de eerste start", () => {
    const w = parseWisdomFrame(bytes("wisdom"))!;
    expect(w).toMatchObject({ phase: 1, status: "Planning COMPLEX FORWARD FFT size 4096" });
    expect(w.progress).toBeGreaterThan(0);
    expect(w.progress).toBeLessThan(1);
  });

  it("verzoeken aan de engine hebben het soort dat hij verwacht", () => {
    expect([...audioStreamRequest(true)]).toEqual([golden.verzoeken.audioverzoek, 1]);
    expect([...displayStreamRequest(false)]).toEqual([MsgType.DisplayStreamRequest, 0]);
  });
});

describe("kapotte frames", () => {
  const names = (Object.keys(golden) as (Name | "verzoeken")[]).filter((n): n is Name => n !== "verzoeken" && n !== "wisdom");
  it.each(names)("%s: op elke plek afgekapt geeft geen fout", (name) => {
    const all = bytes(name);
    for (let n = 1; n < all.byteLength; n++) expect(() => parseFrame(all.slice(0, n)), `${n} bytes`).not.toThrow();
  });

  it("een onbekend soort wordt overgeslagen", () => {
    expect(parseFrame(new Uint8Array([0xee, 1, 2]).buffer)).toEqual({ kind: "other", type: 0xee, bytes: 3 });
  });
});

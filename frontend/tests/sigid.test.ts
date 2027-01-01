// Signaalherkenning met nagemaakte signalen. Meer ruis: VITE_RUIS=0.3 npx vitest run sigid
import { expect, it } from "vitest";
import { HELL_MODES, hellModulate } from "../src/engine/hell";
import { identify } from "../src/engine/sigid";
import { addNoise, extraSynths, rng, SYNTHS } from "../src/engine/sigsynth";
import { SSTV_MODES, sstvEncode } from "../src/engine/sstv";

const noise = Number(import.meta.env.VITE_RUIS ?? 0.05);
const all = [
  ...SYNTHS,
  ...extraSynths({
    sstv: (id, fs) => {
      const m = SSTV_MODES.find((m) => m.id === id)!;
      const r = rng(3);
      const img = new Uint8ClampedArray(m.width * m.height * 4).map((_, i) => (i % 4 === 3 ? 255 : Math.floor(128 + 100 * Math.sin(i / 97) * r())));
      return sstvEncode(m, img, fs);
    },
    hell: (id, fs) => hellModulate("CQ CQ DE PE5JW PE5JW K ", HELL_MODES.find((m) => m.id === id)!, 1000, fs),
  }),
];

it.each(all.map((s) => [s.id, s] as const))("%s", (_, s) => {
  const fs = s.wide ? 24000 : 12000;
  const r = rng(7);
  const top = identify(addNoise(s.make(fs, 8, r), noise, r), fs).candidates[0];
  expect(top?.name.startsWith(s.expect), `herkend als ${top?.name ?? "niets"}, moet ${s.expect} zijn`).toBe(true);
});

// Test van de signaalherkenning met nagemaakte signalen:  npx tsx scripts/sigid-test.mts [ruis]
// afc.ts haalt i18n binnen, dat een browser verwacht
const g = globalThis as any;
g.window = g;
g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
g.addEventListener = () => {};
g.document = { documentElement: { dataset: {}, setAttribute() {}, style: { setProperty() {} } }, addEventListener() {} };
const { identify } = await import("../src/engine/sigid.ts");
g.ImageData = class { data: Uint8ClampedArray; width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
const { SYNTHS: BASE, extraSynths, addNoise, rng } = await import("../src/engine/sigsynth.ts");
const { SSTV_MODES, sstvEncode } = await import("../src/engine/sstv.ts");
const { HELL_MODES, hellModulate } = await import("../src/engine/hell.ts");
const SYNTHS = [
  ...BASE,
  ...extraSynths({
    sstv: (id, fs) => {
      const m = SSTV_MODES.find((m: any) => m.id === id)!;
      const r = rng(3);
      const img = new Uint8ClampedArray(m.width * m.height * 4).map((_, i) => (i % 4 === 3 ? 255 : Math.floor(128 + 100 * Math.sin(i / 97) * r())));
      return sstvEncode(m, img, fs);
    },
    hell: (id, fs) => hellModulate("CQ CQ DE PE5JW PE5JW K ", HELL_MODES.find((m: any) => m.id === id)!, 1000, fs),
  }),
];

const noise = Number(process.argv[2] ?? 0.05);
const only = process.argv[3];
let ok = 0;
for (const s of SYNTHS) {
  if (only && s.id !== only) continue;
  const fs = s.wide ? 24000 : 12000;
  const r = rng(Number(process.env.SEED ?? 7));
  const x = addNoise(s.make(fs, 8, r), noise, r);
  const t0 = performance.now();
  const res = identify(x, fs);
  const ms = performance.now() - t0;
  const top = res.candidates[0];
  const pass = !!top && top.name.startsWith(s.expect);
  if (pass) ok++;
  const f = res.features!;
  console.log(`${pass ? "OK  " : "FOUT"} ${s.id.padEnd(12)} → ${top?.name ?? "-"} (${top ? Math.round(top.confidence * 100) : 0}%) ${top?.detail ?? ""}  [${ms.toFixed(0)} ms]`);
  if (!pass || only)
    console.log("     ", JSON.stringify({ ...f, tones: f?.tones.slice(0, 12).map((v) => +v.toFixed(1)) }, (k, v) => (typeof v === "number" ? +v.toFixed(3) : v)), res.candidates.slice(1).map((c) => c.name));
}
console.log(`${ok}/${only ? 1 : SYNTHS.length} goed bij ruis ${noise}`);

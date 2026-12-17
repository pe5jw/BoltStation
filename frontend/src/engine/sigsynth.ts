// Testsignalen voor de signaalherkenning (sigid.ts): nagemaakte digimodes,
// utility-, militaire en radarsignalen. Alleen voor tests en de knop
// "Testsignaal" in de analyse; er gaat niets de lucht in.

export interface Synth {
  id: string;
  /** verwachte naam (begin van SigCandidate.name) */
  expect: string;
  /** breedband nodig (24 kHz) */
  wide?: boolean;
  make(fs: number, seconds: number, rnd: () => number): Float32Array;
}

/** Herhaalbare toevalsgenerator. */
export function rng(seed = 1): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function addNoise(x: Float32Array, level: number, rnd: () => number): Float32Array {
  const y = new Float32Array(x.length);
  // level = ruis-rms / signaal-rms over de hele audioband (1 = 0 dB)
  let e = 0;
  for (const v of x) e += v * v;
  const rms = Math.sqrt(e / (x.length || 1)) || 1;
  for (let i = 0; i < x.length; i++) {
    const g = Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
    y[i] = x[i] + g * level * rms;
  }
  return y;
}

/** Continue-fase FSK met een rij toonnummers. */
function fsk(fs: number, n: number, baud: number, f0: number, spacing: number, sym: (i: number) => number, gate?: (t: number) => boolean) {
  const x = new Float32Array(n);
  const seq = Array.from({ length: Math.ceil((n / fs) * baud) + 2 }, (_, k) => sym(k));
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const s = seq[Math.floor(t * baud)];
    ph += (2 * Math.PI * (f0 + s * spacing)) / fs;
    x[i] = gate && !gate(t) ? 0 : Math.sin(ph);
  }
  return x;
}

/** Lineaire PSK met verhoogde-cosinus-pulsen (overlap één symbool), symbolen als fasehoek. */
function psk(fs: number, n: number, baud: number, fc: number, phase: (i: number) => number) {
  const x = new Float32Array(n);
  const sps = fs / baud;
  const ph0 = Array.from({ length: Math.ceil(n / sps) + 2 }, (_, k) => phase(k));
  phase = (k) => ph0[k];
  for (let i = 0; i < n; i++) {
    const t = i / sps;
    const k = Math.floor(t);
    const fr = t - k;
    // overgang in de tweede helft van het symbool (cosinus-overvloeiing)
    const a = phase(k);
    const b = phase(k + 1);
    const w = fr < 0.5 ? 0 : 0.5 - 0.5 * Math.cos(2 * Math.PI * (fr - 0.5));
    const re = (1 - w) * Math.cos(a) + w * Math.cos(b);
    const im = (1 - w) * Math.sin(a) + w * Math.sin(b);
    const ph = (2 * Math.PI * fc * i) / fs;
    x[i] = re * Math.cos(ph) - im * Math.sin(ph);
  }
  return x;
}

/** Vaste reeks symbolen (0…m-1) met eigen zaad. */
function table(len: number, m: number, seed: number) {
  const r = rng(seed);
  return Array.from({ length: len }, () => Math.floor(r() * m));
}

const ramp = (t: number, on: number, edge = 0.004) => Math.min(1, t / edge, (on - t) / edge);

/** Extra testsignalen die de echte BoltStation-modulatoren gebruiken (alleen in tests aan te roepen). */
export function extraSynths(mods: {
  sstv?: (id: string, fs: number) => Float32Array;
  hell?: (id: string, fs: number) => Float32Array;
}): Synth[] {
  const out: Synth[] = [];
  const loop = (x: Float32Array, n: number) => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = x[i % x.length]; return y; };
  if (mods.sstv) for (const [id, name] of [["M1", "SSTV (Martin M1)"], ["S1", "SSTV (Scottie S1)"], ["R36", "SSTV (Robot 36)"], ["PD120", "SSTV (PD 120)"]] as const)
    out.push({ id: `sstv-${id}`, expect: name, make: (fs, sec) => { const x = mods.sstv!(id, fs); return x.subarray(Math.floor(fs * 1), Math.floor(fs * (1 + sec))).slice(); } });
  if (mods.hell) for (const [id, name] of [["feld", "Feld Hell"], ["fsk245", "FSK Hell 245"]] as const)
    out.push({ id: `hell-${id}`, expect: name, make: (fs, sec) => loop(mods.hell!(id, fs), fs * sec) });
  return out;
}

export const SYNTHS: Synth[] = [
  {
    id: "psk31", expect: "PSK31",
    make: (fs, sec, r) => psk(fs, fs * sec, 31.25, 1500, (i) => (r() < 0.5 ? 0 : Math.PI) + 0 * i),
  },
  {
    id: "qpsk31", expect: "QPSK31",
    make: (fs, sec, r) => psk(fs, fs * sec, 31.25, 1500, () => (Math.floor(r() * 4) * Math.PI) / 2),
  },
  {
    id: "psk125", expect: "PSK125",
    make: (fs, sec, r) => psk(fs, fs * sec, 125, 1200, () => (r() < 0.5 ? 0 : Math.PI)),
  },
  {
    id: "rtty", expect: "RTTY 170",
    make: (fs, sec, r) => { const d = table(2000, 2, Math.floor(r() * 1e6)); return fsk(fs, fs * sec, 45.45, 2125, 170, (i) => d[i % d.length]); },
  },
  {
    id: "navtex", expect: "NAVTEX",
    make: (fs, sec, r) => { const d = table(4000, 2, Math.floor(r() * 1e6)); return fsk(fs, fs * sec, 100, 1615, 170, (i) => d[i % d.length]); },
  },
  {
    id: "sitora", expect: "SITOR-A",
    make: (fs, sec, r) => { const d = table(4000, 2, Math.floor(r() * 1e6)); return fsk(fs, fs * sec, 100, 1615, 170, (i) => d[i % d.length], (t) => t % 0.45 < 0.21); },
  },
  {
    id: "pactor", expect: "Pactor-I",
    make: (fs, sec, r) => { const d = table(4000, 2, Math.floor(r() * 1e6)); return fsk(fs, fs * sec, 100, 1400, 200, (i) => d[i % d.length], (t) => t % 1.25 < 0.96); },
  },
  {
    id: "olivia", expect: "Olivia / Contestia 8/250",
    make: (fs, sec, r) => fsk(fs, fs * sec, 31.25, 1500 - 125 + 15.625, 31.25, () => Math.floor(r() * 8)),
  },
  {
    id: "mfsk16", expect: "MFSK16",
    make: (fs, sec, r) => fsk(fs, fs * sec, 15.625, 1375, 15.625, () => Math.floor(r() * 16)),
  },
  {
    id: "dominoex", expect: "DominoEX",
    // IFK: elk symbool ligt 2…17 tonen verder dan het vorige (nooit dezelfde toon)
    make: (fs, sec, r) => { let cur = 0; const seq: number[] = []; for (let i = 0; i < 2000; i++) { cur = (cur + 2 + Math.floor(r() * 16)) % 18; seq.push(cur); } return fsk(fs, fs * sec, 10.77, 1400, 10.77, (i) => seq[i % seq.length]); },
  },
  {
    id: "ft8", expect: "FT8",
    make: (fs, sec, r) => fsk(fs, fs * sec, 6.25, 1200, 6.25, () => Math.floor(r() * 8)),
  },
  {
    id: "ale", expect: "ALE",
    make: (fs, sec, r) => fsk(fs, fs * sec, 125, 750, 250, () => Math.floor(r() * 8)),
  },
  {
    id: "stanag4285", expect: "STANAG 4285",
    make: (fs, sec, r) => {
      // frame 256: 80 sync + 4 × (32 data + 16 probe); 8PSK, 2400 Bd op 1800 Hz
      const sync = table(80, 2, 4285);
      const probe = table(16, 8, 77);
      const ph = (k: number) => {
        const j = k % 256;
        if (j < 80) return sync[j] * Math.PI;
        const q = (j - 80) % 48;
        if (q >= 32) return (probe[q - 32] * Math.PI) / 4;
        return (Math.floor(r() * 8) * Math.PI) / 4;
      };
      const memo = new Map<number, number>();
      return psk(fs, fs * sec, 2400, 1800, (k) => { let v = memo.get(k); if (v === undefined) { v = ph(k); memo.set(k, v); } return v; });
    },
  },
  {
    id: "mil110a", expect: "MIL-STD-188-110A",
    make: (fs, sec, r) => {
      const probe = table(16, 8, 110);
      const memo = new Map<number, number>();
      return psk(fs, fs * sec, 2400, 1800, (k) => {
        let v = memo.get(k);
        if (v === undefined) { const q = k % 48; v = q >= 32 ? (probe[q - 32] * Math.PI) / 4 : (Math.floor(r() * 8) * Math.PI) / 4; memo.set(k, v); }
        return v;
      });
    },
  },
  {
    id: "hfdl", expect: "HFDL",
    make: (fs, sec, r) => { const memo = new Map<number, number>(); return psk(fs, fs * sec, 1800, 1440, (k) => { let v = memo.get(k); if (v === undefined) { v = (Math.floor(r() * 8) * Math.PI) / 4; memo.set(k, v); } return v; }); },
  },
  {
    id: "link11", expect: "Link-11",
    make: (fs, sec, r) => {
      const tones = [605, ...Array.from({ length: 15 }, (_, i) => 935 + 110 * i)];
      const n = fs * sec;
      const x = new Float32Array(n);
      const sps = fs / 75;
      for (const f of tones) {
        let ph0 = 0;
        let last = -1;
        for (let i = 0; i < n; i++) {
          const k = Math.floor(i / sps);
          if (k !== last) { last = k; if (f !== 605) ph0 = (Math.floor(r() * 4) * Math.PI) / 2; }
          x[i] += Math.sin((2 * Math.PI * f * i) / fs + ph0) / 8;
        }
      }
      return x;
    },
  },
  {
    id: "mil39", expect: "MIL-STD-188-110A 39",
    make: (fs, sec, r) => {
      const tones = [393.75, ...Array.from({ length: 39 }, (_, i) => 675 + 56.25 * i)];
      const n = fs * sec;
      const x = new Float32Array(n);
      const sps = fs / 44.44;
      for (const f of tones) {
        let ph0 = 0;
        let last = -1;
        for (let i = 0; i < n; i++) {
          const k = Math.floor(i / sps);
          if (k !== last) { last = k; if (f > 400) ph0 = (Math.floor(r() * 4) * Math.PI) / 2; }
          x[i] += Math.sin((2 * Math.PI * f * i) / fs + ph0) / 12;
        }
      }
      return x;
    },
  },
  {
    id: "drm", expect: "DRM", wide: true,
    make: (fs, sec, r) => {
      const n = fs * sec;
      const x = new Float32Array(n);
      const sp = 41.667;
      const sps = fs / 37.5;
      for (let c = 0; c < 220; c++) {
        const f = 1000 + c * sp;
        let a = 0, b = 0, last = -1;
        for (let i = 0; i < n; i++) {
          const k = Math.floor(i / sps);
          if (k !== last) { last = k; a = r() * 2 - 1; b = r() * 2 - 1; }
          const ph = (2 * Math.PI * f * i) / fs;
          x[i] += (a * Math.cos(ph) + b * Math.sin(ph)) / 30;
        }
      }
      return x;
    },
  },
  {
    id: "fax", expect: "Weerkaart",
    make: (fs, sec, r) => {
      // 120 regels/min, beeld met verticale samenhang
      const W = 1200;
      const prof = new Float32Array(W);
      let v = 0.5;
      for (let i = 0; i < W; i++) { v = Math.min(1, Math.max(0, v + (r() - 0.5) * 0.08)); prof[i] = v; }
      const n = fs * sec;
      const x = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / fs;
        const line = Math.floor(t / 0.5);
        const col = Math.floor(((t % 0.5) / 0.5) * W);
        const p = Math.min(1, Math.max(0, prof[col] + 0.05 * Math.sin(line * 0.3 + col * 0.01)));
        ph += (2 * Math.PI * (1500 + 800 * p)) / fs;
        x[i] = Math.sin(ph);
      }
      return x;
    },
  },
  {
    id: "radar-pulse", expect: "Radar (gepulst", wide: true,
    make: (fs, sec, r) => {
      const n = fs * sec;
      const x = new Float32Array(n);
      const prf = 50;
      for (let i = 0; i < n; i++) {
        const t = (i / fs) % (1 / prf);
        if (t < 0.0015) x[i] = (r() * 2 - 1) * Math.sin((Math.PI * t) / 0.0015);
      }
      // grof bandbegrenzen tot ≈ 9 kHz
      for (let i = n - 1; i > 0; i--) x[i] = 0.6 * x[i] + 0.4 * x[i - 1];
      return x;
    },
  },
  {
    id: "radar-fmcw", expect: "OTH-radar", wide: true,
    make: (fs, sec) => {
      const n = fs * sec;
      const x = new Float32Array(n);
      const rate = 50; // vegen per seconde
      const f0 = 300, f1 = 9700;
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = (i / fs) % (1 / rate);
        const f = f0 + (f1 - f0) * t * rate;
        ph += (2 * Math.PI * f) / fs;
        x[i] = Math.sin(ph);
      }
      return x;
    },
  },
  {
    id: "timesig", expect: "Tijdsein",
    make: (fs, sec) => {
      const n = fs * sec;
      const x = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = (i / fs) % 1;
        if (t < 0.1) x[i] = ramp(t, 0.1) * Math.sin((2 * Math.PI * 1000 * i) / fs);
      }
      return x;
    },
  },
];

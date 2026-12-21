// Ontvangen audio (bijv. 48 kHz) → 3200 Hz met het gevolgde CW-signaal op 800 Hz,
// zoals het smalle DeepCW-model het verwacht (het kijkt maar ±12,5 Hz rond 800 Hz).
//
// Werkwijze: complex mengen met de toon van het signaal (→ 0 Hz), optellen-en-
// dumpen naar ~9,6 kHz, een complex FIR-laagdoorlaatfilter (±150 Hz) dat precies
// op de 3200 Hz-momenten wordt uitgerekend, en daarna weer omhoog naar 800 Hz.
// Buren verder dan ~200 Hz verdwijnen zo al vóór het model.

export const TARGET_RATE = 3200;
export const TARGET_TONE_HZ = 800;
const CUTOFF_HZ = 150;

export class DownConverter {
  /**
   * cutoffHz: halve bandbreedte rond de toon (DeepCW 150 Hz; DeepRTTY breder).
   * flip: spectrum spiegelen (een toon boven de middenfrequentie komt eronder).
   */
  constructor(
    private cutoffHz = CUTOFF_HZ,
    private flip = false,
  ) {}
  /** Spiegelen aan/uit (bij RTTY: mark hoog of laag in de audio). */
  setFlip(on: boolean) {
    this.flip = on;
  }
  private rate = 0;
  private d1 = 1;
  private r1 = 0;
  private taps = new Float32Array(0);
  // na stap 1: complexe ringbuffer
  private hi = new Float32Array(0);
  private hq = new Float32Array(0);
  private hpos = 0;
  private hcount = 0;
  // optellen-en-dumpen
  private accI = 0;
  private accQ = 0;
  private accN = 0;
  // menger
  private phase = 0;
  private toneHz = 600;
  // uitgang
  private outPhase = 0; // fase van de 800 Hz-draaggolf
  private tNext = 0; // tijd (in r1-samples) van de volgende uitgangssample
  private tNow = 0; // aantal r1-samples tot nu toe

  /** Toonhoogte van het signaal in de audio (Hz). */
  setTone(hz: number) {
    this.toneHz = hz;
  }
  get tone() {
    return this.toneHz;
  }

  private setup(rate: number) {
    this.rate = rate;
    this.d1 = Math.max(1, Math.floor(rate / 9600));
    this.r1 = rate / this.d1;
    // Blackman-venster sinc, lengte ~ 4 / (overgang) met overgang ≈ 150 Hz
    const n = Math.max(63, Math.round((4 * this.r1) / this.cutoffHz) | 1);
    const t = new Float32Array(n);
    const fc = this.cutoffHz / this.r1;
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      const m = i - (n - 1) / 2;
      const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
      const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (n - 1));
      t[i] = sinc * w;
      sum += t[i];
    }
    for (let i = 0; i < n; i += 1) t[i] /= sum;
    this.taps = t;
    this.hi = new Float32Array(n * 2);
    this.hq = new Float32Array(n * 2);
    this.hpos = 0;
    this.hcount = 0;
    this.accI = this.accQ = 0;
    this.accN = 0;
    this.tNext = 0;
    this.tNow = 0;
  }

  /** Verwerk een blok; geeft de nieuwe 3200 Hz-samples terug. */
  process(samples: Float32Array, rate: number): Float32Array {
    if (rate !== this.rate) this.setup(rate);
    const out: number[] = [];
    const step = (2 * Math.PI * this.toneHz) / rate;
    const n = this.taps.length;
    const ratio = this.r1 / TARGET_RATE; // r1-samples per uitgangssample
    const outStep = (2 * Math.PI * TARGET_TONE_HZ) / TARGET_RATE;
    for (let k = 0; k < samples.length; k += 1) {
      const x = samples[k];
      this.accI += x * Math.cos(this.phase);
      this.accQ -= x * Math.sin(this.phase);
      this.phase += step;
      if (this.phase > Math.PI) this.phase -= 2 * Math.PI;
      if (++this.accN < this.d1) continue;
      // nieuwe r1-sample in de ringbuffer (dubbel opgeslagen: geen modulo in de FIR)
      const vi = this.accI / this.d1;
      const vq = this.accQ / this.d1;
      this.accI = this.accQ = 0;
      this.accN = 0;
      this.hi[this.hpos] = this.hi[this.hpos + n] = vi;
      this.hq[this.hpos] = this.hq[this.hpos + n] = vq;
      this.hpos = (this.hpos + 1) % n;
      this.hcount += 1;
      this.tNow += 1;
      // uitgangssamples die nu berekend kunnen worden
      while (this.tNext <= this.tNow - 1) {
        this.tNext += ratio;
        if (this.hcount < n) continue;
        let si = 0;
        let sq = 0;
        const sgn = this.flip ? -1 : 1;
        const base = this.hpos; // oudste sample
        for (let j = 0; j < n; j += 1) {
          si += this.hi[base + j] * this.taps[j];
          sq += this.hq[base + j] * this.taps[j];
        }
        // terug omhoog naar 800 Hz (reëel)
        out.push(2 * (si * Math.cos(this.outPhase) - sgn * sq * Math.sin(this.outPhase)));
        this.outPhase += outStep;
        if (this.outPhase > Math.PI) this.outPhase -= 2 * Math.PI;
      }
    }
    return Float32Array.from(out);
  }
}

/**
 * Zoekt in de 3200 Hz-uitgang (signaal rond 800 Hz) de echte toon: het model
 * kijkt maar ±12,5 Hz breed, dus de menger moet op ±10 Hz kloppen. Kiest de
 * piek die het dichtst bij de gewenste toon ligt (niet de sterkste), zodat een
 * sterk station ernaast de decoder niet wegtrekt.
 */
export class ToneTracker {
  private hist = new Float32Array(TARGET_RATE * 2);
  private n = 0;

  /** Na een toonwissel: oude audio (signaal op de oude plek) vergeten. */
  clear() {
    this.n = 0;
  }

  push(x: Float32Array) {
    if (x.length >= this.hist.length) {
      this.hist.set(x.subarray(x.length - this.hist.length));
    } else {
      this.hist.copyWithin(0, x.length);
      this.hist.set(x, this.hist.length - x.length);
    }
    this.n = Math.min(this.hist.length, this.n + x.length);
  }

  /**
   * Afwijking (Hz) van het signaal t.o.v. 800 Hz in de uitgang, of null als er
   * niets duidelijks is. `prefer` = gewenste afwijking (waar de operator wil luisteren).
   */
  offset(prefer = 0, span = 100, maxFromPrefer = 70): number | null {
    if (this.n < this.hist.length / 2) return null;
    const x = this.hist.subarray(this.hist.length - this.n);
    const pow: number[] = [];
    const offs: number[] = [];
    for (let d = -span; d <= span; d += 2) {
      // Goertzel op 800 + d
      const w = (2 * Math.PI * (TARGET_TONE_HZ + d)) / TARGET_RATE;
      const c = 2 * Math.cos(w);
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < x.length; i += 1) {
        const s0 = x[i] + c * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      pow.push(s1 * s1 + s2 * s2 - c * s1 * s2);
      offs.push(d);
    }
    const sorted = [...pow].sort((a, b) => a - b);
    const noise = sorted[Math.floor(sorted.length / 2)] || 1e-12;
    // sterkste piek binnen het venster; zijbanden van het seinen zijn veel zwakker
    let maxIn = 0;
    for (let i = 0; i < pow.length; i += 1) if (Math.abs(offs[i] - prefer) <= maxFromPrefer) maxIn = Math.max(maxIn, pow[i]);
    let best: number | null = null;
    for (let i = 1; i < pow.length - 1; i += 1) {
      if (pow[i] < pow[i - 1] || pow[i] < pow[i + 1] || pow[i] < noise * 8) continue;
      if (Math.abs(offs[i] - prefer) > maxFromPrefer) continue;
      // alleen echte signalen (≥ −8 dB t.o.v. de sterkste); daarvan de dichtstbijzijnde
      if (pow[i] < maxIn * 0.16) continue;
      // parabolisch verfijnen
      const a = pow[i - 1];
      const b = pow[i];
      const cc = pow[i + 1];
      const den = a - 2 * b + cc;
      const frac = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - cc)) / den)) : 0;
      const d = offs[i] + frac * 2;
      if (best == null || Math.abs(d - prefer) < Math.abs(best - prefer)) best = d;
    }
    return best;
  }
}

// BoltStation: RX-audio afspelen in de browser met een kleine, meegroeiende buffer.
// Ontvangt mono-blokken (Float32Array) met hun samplerate; leest met lineaire
// interpolatie en past de leessnelheid een fractie aan om de buffer op de
// doelgrootte te houden (geen hoorbare sprongen).
class BsRx extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 1 << 17; // ≈ 2,7 s bij 48 kHz
    this.buf = new Float32Array(this.size);
    this.w = 0; // schrijfpositie (samples, oplopend)
    this.r = 0; // leespositie (fractioneel, oplopend)
    this.inRate = sampleRate;
    this.playing = false;
    this.minMs = 40;
    this.maxMs = 400;
    this.targetMs = 60;
    this.hold = false;
    this.limitsSet = false;
    this.underruns = 0;
    this.calm = 0; // blokken sinds de laatste onderloop
    this.report = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === "pcm") {
        if (this.hold) return;
        if (m.rate && m.rate !== this.inRate) {
          this.inRate = m.rate;
          this.w = 0;
          this.r = 0;
          this.playing = false;
        }
        const d = m.data;
        for (let i = 0; i < d.length; i++) this.buf[(this.w + i) & (this.size - 1)] = d[i];
        this.w += d.length;
        // veel te ver achter (tab in de achtergrond): terug naar het doel
        const maxFill = (this.inRate * (this.targetMs + 250)) / 1000;
        if (this.w - this.r > maxFill) this.r = this.w - (this.inRate * this.targetMs) / 1000;
      } else if (m.type === "limits") {
        const first = !this.limitsSet;
        this.limitsSet = true;
        this.minMs = m.minMs;
        this.maxMs = m.maxMs;
        // eerste keer: op de kleinste buffer beginnen
        this.targetMs = first ? this.minMs : Math.max(this.minMs, Math.min(this.maxMs, this.targetMs));
      } else if (m.type === "hold") {
        // zenden: niets afspelen, niets bufferen, haperingen tellen niet mee.
        // Na het zenden: leeg beginnen op de kleinste buffer (snel terug naar RX).
        this.hold = !!m.on;
        this.w = 0;
        this.r = 0;
        this.playing = false;
        if (!m.on) this.targetMs = this.minMs;
      } else if (m.type === "reset") {
        this.w = 0;
        this.r = 0;
        this.playing = false;
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0][0];
    const n = out.length;
    if (this.hold) {
      out.fill(0);
      for (let c = 1; c < outputs[0].length; c++) outputs[0][c].fill(0);
      this.tick(out.length, 0);
      return true;
    }
    const fill = this.w - this.r;
    const target = (this.inRate * this.targetMs) / 1000;
    if (!this.playing) {
      if (fill >= target) this.playing = true;
      else {
        out.fill(0);
        this.tick(n, fill);
        return true;
      }
    }
    // leessnelheid: ±2 % rond de samplerate-verhouding, naar de doelbuffer toe
    const err = (fill - target) / Math.max(1, target);
    const drift = 1 + Math.max(-0.02, Math.min(0.02, err * 0.03));
    const step = (this.inRate / sampleRate) * drift;
    const mask = this.size - 1;
    for (let i = 0; i < n; i++) {
      if (this.w - this.r < 2) {
        // onderloop: stil, en de buffer wordt wat groter
        out.fill(0, i);
        this.playing = false;
        this.underruns++;
        this.calm = 0;
        this.targetMs = Math.min(this.maxMs, this.targetMs * 1.3 + 5);
        break;
      }
      const ip = Math.floor(this.r);
      const f = this.r - ip;
      const a = this.buf[ip & mask];
      const b = this.buf[(ip + 1) & mask];
      out[i] = a + (b - a) * f;
      this.r += step;
    }
    // lang geen onderloop: voorzichtig kleiner (lagere vertraging)
    if (++this.calm > (sampleRate / n) * 8) {
      this.calm = 0;
      this.targetMs = Math.max(this.minMs, this.targetMs - 5);
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    this.tick(n, this.w - this.r);
    return true;
  }

  tick(n, fill) {
    this.report += n;
    if (this.report >= sampleRate / 2) {
      this.report = 0;
      this.port.postMessage({ fillMs: (fill / this.inRate) * 1000, targetMs: this.targetMs, underruns: this.underruns, playing: this.playing, hold: this.hold });
    }
  }
}
registerProcessor("bs-rx", BsRx);

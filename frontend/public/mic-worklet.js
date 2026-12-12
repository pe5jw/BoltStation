// BoltStation: microfoon in blokken van 960 samples (20 ms bij 48 kHz) naar de pagina,
// met piekniveau voor de meter. Versterking gebeurt hier al (gain in de opties).
class BsMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(960);
    this.fill = 0;
    this.gain = 1;
    this.peak = 0;
    this.port.onmessage = (e) => {
      if (e.data.type === "gain") this.gain = e.data.value;
    };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      let v = ch[i] * this.gain;
      if (v > 1) v = 1;
      else if (v < -1) v = -1;
      const a = v < 0 ? -v : v;
      if (a > this.peak) this.peak = a;
      this.block[this.fill++] = v;
      if (this.fill === 960) {
        const out = this.block;
        this.port.postMessage({ pcm: out, peak: this.peak }, [out.buffer]);
        this.block = new Float32Array(960);
        this.fill = 0;
        this.peak = 0;
      }
    }
    return true;
  }
}
registerProcessor("bs-mic", BsMic);

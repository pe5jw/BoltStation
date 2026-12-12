// "Slimme" RTTY-decoder (tweede optie naast de klassieke in rtty.ts).
//
// Verschil met de klassieke UART, die op elke flank begint en elk bit op één
// moment bekijkt:
//  1. optimale detectie: per bit de energie van mark en space over het hele bit
//     (complex mengen + integreren-en-dumpen), in plaats van een filteruitgang op
//     één moment; mark en space elk genormaliseerd op hun eigen niveau (zoals de
//     ATC van MMTTY), zodat selectieve fading (één toon zakt weg) niet alles
//     naar de andere toon trekt;
//  2. tekens als geheel: voor elke mogelijke startpositie een score voor het hele
//     patroon (mark ervoor, startbit = space, 5 databits zo duidelijk mogelijk,
//     stopbit = mark) en de beste positie in het venster kiezen; een losse
//     ruispiek is dan geen startbit meer;
//  3. ritme: na een teken wordt het volgende ~7,5 bit later verwacht (zenders
//     sturen tekens aaneen); een positie op dat ritme krijgt voorrang;
//  4. zekerheid per teken (zwakste bit): twijfelgevallen kunnen grijs getoond worden.
//
// Geen neuraal netwerk, wel kansrekening light, in de geest van GRITTY.

import { C_FIGS, C_LTRS, FIGS, LTRS, signalQuality, ToneFilter, tones, type RttySettings } from "./rtty";

const SPB = 8; // samples per bit in de interne stroom
const BITS = 7.5; // start + 5 data + 1,5 stop
const PERIOD = Math.round(BITS * SPB); // 60
const MIN_GAP = 7 * SPB; // volgend teken op z'n vroegst na 1 stopbit
const RESYNC_MARGIN = 0.25; // zoveel beter moet een positie buiten het ritme zijn om opnieuw te synchroniseren
const DETECT = 0.22; // start en stop moeten minstens zo duidelijk zijn

export interface SmartChar {
  ch: string;
  /** 0…1: zekerheid van het zwakste bit */
  conf: number;
}

export class SmartRttyDecoder {
  private markF!: ToneFilter;
  private spaceF!: ToneFilter;
  private key = "";
  private figs = false;
  private dec = 1; // ingangssamples per segment (1/SPB bit)
  private frac = 0;
  // mengers
  private wm = 0;
  private ws = 0;
  private pm = 0;
  private ps = 0;
  // lopend segment
  private ami = 0;
  private amq = 0;
  private asi = 0;
  private asq = 0;
  // segmenten (complex), absolute index = base + i
  private mi: number[] = [];
  private mq: number[] = [];
  private si: number[] = [];
  private sq: number[] = [];
  private base = 0;
  private next = 0; // vroegste startpositie voor het volgende teken
  private pred = -1; // verwachte startpositie (ritme), -1 = geen
  // niveau per toon (ATC)
  private lm = 0;
  private ls = 0;
  // squelch: gemiddelde signaalkwaliteit
  private qAvg = 0;
  private qA = 0;
  quality = 0;
  /** voor de afstemindicator (zelfde vorm als de klassieke decoder) */
  level = { mark: 0, space: 0, quality: 0 };
  private sumM = 0;
  private sumS = 0;
  private sumN = 0;

  constructor(
    private settings: () => RttySettings,
    private engineMode: () => string | undefined,
    private onChar: (c: SmartChar) => void,
  ) {}

  private setup(rate: number) {
    const s = this.settings();
    const t = tones(s, this.engineMode());
    const key = `${rate}|${t.mark}|${t.space}|${s.baud}`;
    if (key === this.key) return;
    this.key = key;
    const a = 1 - Math.exp((-2 * Math.PI * s.baud * 1.1) / rate);
    this.markF = new ToneFilter(t.mark, rate, a);
    this.spaceF = new ToneFilter(t.space, rate, a);
    this.wm = (2 * Math.PI * t.mark) / rate;
    this.ws = (2 * Math.PI * t.space) / rate;
    this.dec = rate / (s.baud * SPB);
    this.qA = 1 - Math.exp(-1 / (rate * 0.15)); // ~150 ms
    this.mi = [];
    this.mq = [];
    this.si = [];
    this.sq = [];
    this.base = 0;
    this.next = 0;
    this.pred = -1;
    this.lm = this.ls = 0;
  }

  push(samples: Float32Array, rate: number) {
    this.setup(rate);
    for (let i = 0; i < samples.length; i += 1) {
      const x = samples[i];
      // kwaliteit (squelch/indicator) uit de gewone toonfilters
      const m = this.markF.step(x);
      const sp = this.spaceF.step(x);
      this.qAvg += this.qA * (Math.abs(m - sp) / (m + sp + 1e-12) - this.qAvg);
      this.sumM += m;
      this.sumS += sp;
      if (++this.sumN >= rate / 20) {
        this.level = { mark: this.sumM / this.sumN, space: this.sumS / this.sumN, quality: signalQuality(this.qAvg) };
        this.sumM = this.sumS = this.sumN = 0;
      }
      // complex mengen en integreren
      this.ami += x * Math.cos(this.pm);
      this.amq -= x * Math.sin(this.pm);
      this.asi += x * Math.cos(this.ps);
      this.asq -= x * Math.sin(this.ps);
      this.pm += this.wm;
      this.ps += this.ws;
      if (this.pm > Math.PI) this.pm -= 2 * Math.PI;
      if (this.ps > Math.PI) this.ps -= 2 * Math.PI;
      this.frac += 1;
      if (this.frac >= this.dec) {
        this.frac -= this.dec;
        this.mi.push(this.ami);
        this.mq.push(this.amq);
        this.si.push(this.asi);
        this.sq.push(this.asq);
        this.ami = this.amq = this.asi = this.asq = 0;
      }
    }
    this.quality = signalQuality(this.qAvg);
    this.scan();
  }

  /** Energie van mark en space over bit b van een teken dat op t begint. */
  private energies(t: number, b: number) {
    const s0 = t + b * SPB - this.base;
    let mi = 0;
    let mq = 0;
    let si = 0;
    let sq = 0;
    for (let k = 0; k < SPB; k += 1) {
      mi += this.mi[s0 + k];
      mq += this.mq[s0 + k];
      si += this.si[s0 + k];
      sq += this.sq[s0 + k];
    }
    return { em: mi * mi + mq * mq, es: si * si + sq * sq };
  }

  /** Zachte bitwaarde −1 (space) … +1 (mark), per toon genormaliseerd. */
  private soft(t: number, b: number) {
    const { em, es } = this.energies(t, b);
    const lm = this.lm || em + es + 1e-12;
    const ls = this.ls || em + es + 1e-12;
    const m = Math.sqrt(em / lm);
    const s = Math.sqrt(es / ls);
    return (m - s) / (m + s + 1e-12);
  }

  private score(t: number) {
    const pre = this.soft(t - SPB / 2, 0); // half bit vóór de start: mark
    const start = -this.soft(t, 0);
    const stop = this.soft(t, 6);
    let data = 0;
    let weakest = Math.min(start, stop);
    for (let b = 1; b <= 5; b += 1) {
      const v = Math.abs(this.soft(t, b));
      data += v;
      weakest = Math.min(weakest, v);
    }
    return { total: (start + stop + 0.5 * pre + data) / 7.5, start, stop, weakest };
  }

  /** Niveaus per toon bijwerken met de bits van een gevonden teken. */
  private learn(t: number) {
    const a = 0.15;
    for (let b = 0; b <= 6; b += 1) {
      const { em, es } = this.energies(t, b);
      const mark = b === 6 || (b > 0 && b < 6 && this.soft(t, b) > 0);
      if (mark) this.lm = this.lm ? this.lm + a * (em - this.lm) : em;
      else this.ls = this.ls ? this.ls + a * (es - this.ls) : es;
    }
  }

  private misses = 0;

  private scan() {
    const end = this.base + this.mi.length;
    if (this.next < this.base + SPB) this.next = this.base + SPB;
    // venster [next, next + PERIOD) en een heel teken erachter moeten er zijn
    while (this.next + PERIOD + 7 * SPB <= end) {
      // beste positie in het hele venster
      let best = -Infinity;
      let bestT = -1;
      let bestS = null as ReturnType<SmartRttyDecoder["score"]> | null;
      for (let t = this.next; t < this.next + PERIOD; t += 1) {
        const s = this.score(t);
        if (s.total > best) {
          best = s.total;
          bestT = t;
          bestS = s;
        }
      }
      // op het ritme (tekens volgen elkaar op 7,5 bit): kleine afwijking toegestaan
      let lockT = -1;
      let lockS = null as ReturnType<SmartRttyDecoder["score"]> | null;
      if (this.pred >= 0) {
        let lb = -Infinity;
        for (let t = Math.max(this.next, this.pred - 3); t <= this.pred + 3; t += 1) {
          const s = this.score(t);
          if (s.total > lb) {
            lb = s.total;
            lockT = t;
            lockS = s;
          }
        }
      }
      let t = -1;
      let sc = null as ReturnType<SmartRttyDecoder["score"]> | null;
      if (lockS && lockS.start > 0 && lockS.stop > 0 && !(bestS && bestS.total > lockS.total + RESYNC_MARGIN)) {
        // in het ritme: start en stop hoeven alleen de goede kant op te wijzen
        t = lockT;
        sc = lockS;
      } else if (bestS && bestS.start > DETECT && bestS.stop > DETECT) {
        t = bestT;
        sc = bestS;
      }
      if (sc && t >= 0) {
        let code = 0;
        for (let b = 1; b <= 5; b += 1) if (this.soft(t, b) > 0) code |= 1 << (b - 1);
        this.learn(t);
        this.emit(code, Math.max(0, Math.min(1, sc.weakest)));
        this.next = t + MIN_GAP;
        this.pred = t + PERIOD;
        this.misses = 0;
      } else if (this.pred >= 0 && ++this.misses < 2) {
        // één gemist teken: ritme vasthouden
        this.next = this.pred + MIN_GAP - PERIOD + SPB;
        this.pred += PERIOD;
      } else {
        // niets duidelijks: half teken verder, ritme kwijt
        this.next += PERIOD / 2;
        this.pred = -1;
        this.misses = 0;
      }
    }
    // oude segmenten weggooien (houd 1 teken terug)
    const keep = this.next - PERIOD - this.base;
    if (keep > 4 * PERIOD) {
      this.mi.splice(0, keep);
      this.mq.splice(0, keep);
      this.si.splice(0, keep);
      this.sq.splice(0, keep);
      this.base += keep;
    }
  }

  private emit(code: number, conf: number) {
    if (code === C_FIGS) return void (this.figs = true);
    if (code === C_LTRS) return void (this.figs = false);
    const ch = (this.figs ? FIGS : LTRS)[code];
    if (ch === " ") this.figs = false; // USOS
    if (!ch || ch === "\0" || ch === "\x07" || ch === "\r") return;
    // squelch: geen tekens als er geen duidelijk signaal is
    if (this.quality < this.settings().squelch) return;
    this.onChar({ ch, conf });
  }

  reset() {
    this.key = "";
    this.figs = false;
  }
}

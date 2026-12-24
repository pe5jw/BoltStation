// XY-afstemscoop, zoals in MMTTY.
//  - "fsk" (RTTY): uitgang van het mark-filter horizontaal, van het space-filter
//    verticaal. Goed afgestemd = een liggende en een staande ellips die elkaar
//    loodrecht kruisen; scheef = de tonen vallen niet midden in de filters.
//  - "psk" (PSK): het signaal rond de PSK-toon naar 0 Hz gemengd, I horizontaal en
//    Q verticaal. Goed afgestemd BPSK = een streep door het midden die stil staat;
//    draait hij rond, dan zit de toon ernaast.
// Nalichtend groen beeld, automatische versterking.
import { useEffect, useRef } from "react";
import { useEngine } from "../engine/hooks";
import { txPlaying } from "../engine/txaudio";
import { T } from "../i18n";

export type ScopeKind = "fsk" | "psk";

/** Tweede-orde banddoorlaat (RBJ, constante 0 dB piek). */
class Bandpass {
  private b0 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  set(hz: number, bw: number, rate: number) {
    const w = (2 * Math.PI * hz) / rate;
    const q = hz / Math.max(1, bw);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * Math.cos(w)) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  step(x: number) {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export function XyScope({
  kind,
  tones,
  bandwidth,
  size = 150,
}: {
  kind: ScopeKind;
  /** fsk: [mark, space] in Hz; psk: [toon] */
  tones: () => number[];
  /** filterbreedte in Hz (fsk: per toon, psk: totaal) */
  bandwidth: () => number;
  size?: number;
}) {
  const engine = useEngine();
  const ref = useRef<HTMLCanvasElement>(null);
  const tonesRef = useRef(tones);
  tonesRef.current = tones;
  const bwRef = useRef(bandwidth);
  bwRef.current = bandwidth;

  useEffect(() => {
    const fx = new Bandpass();
    const fy = new Bandpass();
    // psk: mengen en twee keer een eenpolig laagdoorlaatfilter
    let ph = 0;
    let i1 = 0, i2 = 0, q1 = 0, q2 = 0;
    let key = "";
    let peak = 1e-6;
    let pts: number[] = [];
    let dec = 0;

    const off = engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return;
      const t = tonesRef.current();
      const bw = bwRef.current();
      const k = `${rate}|${t.join(",")}|${bw}`;
      if (k !== key) {
        key = k;
        if (kind === "fsk") {
          fx.set(t[0], bw, rate);
          fy.set(t[1] ?? t[0], bw, rate);
        }
      }
      const step = Math.max(1, Math.round(rate / 6000)); // ~6000 punten per seconde
      const w = (2 * Math.PI * (t[0] ?? 1000)) / rate;
      const a = 1 - Math.exp((-2 * Math.PI * (bw / 2)) / rate);
      for (let n = 0; n < samples.length; n++) {
        const s = samples[n];
        let x: number;
        let y: number;
        if (kind === "fsk") {
          x = fx.step(s);
          y = fy.step(s);
        } else {
          ph += w;
          if (ph > Math.PI) ph -= 2 * Math.PI;
          i1 += a * (s * Math.cos(ph) - i1);
          q1 += a * (-s * Math.sin(ph) - q1);
          i2 += a * (i1 - i2);
          q2 += a * (q1 - q2);
          x = i2;
          y = q2;
        }
        if (++dec < step) continue;
        dec = 0;
        const m = Math.max(Math.abs(x), Math.abs(y));
        peak = Math.max(m, peak * 0.9995);
        if (pts.length < 8000) pts.push(x, y);
      }
    });

    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 50) return; // 20 beelden per seconde is genoeg
      last = now;
      const cv = ref.current;
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      const W = cv.width;
      const H = cv.height;
      // nalichten
      ctx.fillStyle = "rgba(4,10,6,0.35)";
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(90,140,100,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(W / 2, 0);
      ctx.lineTo(W / 2, H);
      ctx.moveTo(0, H / 2);
      ctx.lineTo(W, H / 2);
      ctx.stroke();
      const g = (0.45 * Math.min(W, H)) / Math.max(peak, 1e-6);
      ctx.fillStyle = "rgba(110,255,140,0.55)";
      for (let i = 0; i < pts.length; i += 2) ctx.fillRect(W / 2 + pts[i] * g, H / 2 - pts[i + 1] * g, 1.5, 1.5);
      pts = [];
    };
    raf = requestAnimationFrame(draw);
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [engine, kind]);

  return (
    <div className="xy-scope" style={{ width: size, height: size }}
      title={kind === "fsk"
        ? T("XY-afstemscoop: mark horizontaal, space verticaal. Goed afgestemd = twee ellipsen die elkaar haaks kruisen.")
        : T("Fasescoop: goed afgestemd PSK = een streep door het midden die stil staat; draait hij rond, dan zit de toon ernaast.")}>
      <canvas ref={ref} width={size} height={size} />
      <span className="xy-label">{kind === "fsk" ? "XY" : "Φ"}</span>
    </div>
  );
}

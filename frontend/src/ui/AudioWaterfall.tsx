import { useEffect, useRef } from "react";
import { specColors, wfPixel } from "../engine/specColors";
import { useEngine } from "../engine/hooks";
import { txPlaying } from "../engine/txaudio";
import { T } from "../i18n";

// Kleine audiowaterval (200…3000 Hz) uit de ontvangstaudio van de engine.
// Klik = toon kiezen. `marks` zijn extra lijnen (bv. de twee FSK-tonen).

const LO = 200;
const HI = 3000;
const N = 4096; // op 12 kHz: ~2,9 Hz per bin

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k);
        const s = Math.sin(a * k);
        const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s;
        const vi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
        re[i + k + len / 2] = re[i + k] - vr;
        im[i + k + len / 2] = im[i + k] - vi;
        re[i + k] += vr;
        im[i + k] += vi;
      }
  }
}

export function AudioWaterfall({ tone, marks = [], onPick, title }: { tone: number; marks?: number[]; onPick: (hz: number) => void; title?: string }) {
  const engine = useEngine();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ring = new Float32Array(N);
    let ri = 0;
    let decim = 0;
    let acc = 0;
    let since = 0;
    const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    const line = () => {
      const cv = ref.current;
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      const re = new Float32Array(N);
      const im = new Float32Array(N);
      for (let i = 0; i < N; i++) re[i] = ring[(ri + i) % N] * win[i];
      fft(re, im);
      const w = cv.width;
      const h = cv.height;
      ctx.drawImage(cv, 0, 0, w, h - 1, 0, 1, w, h - 1);
      const row = ctx.createImageData(w, 1);
      const binHz = 12000 / N;
      const db: number[] = [];
      for (let x = 0; x < w; x++) {
        const b = Math.round((LO + ((HI - LO) * x) / w) / binHz);
        db.push(10 * Math.log10(re[b] * re[b] + im[b] * im[b] + 1e-12));
      }
      const floor = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.3)];
      const ownColors = specColors().decoder;
      for (let x = 0; x < w; x++) {
        const v = Math.max(0, Math.min(1, (db[x] - floor) / 30));
        if (ownColors) {
          wfPixel(row.data, x, v);
          continue;
        }
        row.data[x * 4] = Math.round(255 * Math.min(1, v * 2));
        row.data[x * 4 + 1] = Math.round(255 * Math.max(0, v * 2 - 0.6));
        row.data[x * 4 + 2] = Math.round(80 + 120 * (1 - v));
        row.data[x * 4 + 3] = 255;
      }
      ctx.putImageData(row, 0, 0);
    };
    return engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return;
      const step = Math.max(1, Math.round(rate / 12000));
      for (let i = 0; i < samples.length; i++) {
        acc += samples[i];
        if (++decim < step) continue;
        ring[ri] = acc / step;
        ri = (ri + 1) % N;
        decim = 0;
        acc = 0;
        if (++since >= 2048) {
          since = 0;
          line();
        }
      }
    });
  }, [engine]);
  const xOf = (hz: number) => `${((hz - LO) / (HI - LO)) * 100}%`;
  return (
    <div
      className="psk-wf"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onPick(LO + ((e.clientX - r.left) / r.width) * (HI - LO));
      }}
      title={title ?? T("Klik op een signaal om het te kiezen")}
    >
      <canvas ref={ref} width={700} height={70} />
      <div className="psk-wf-mark" style={{ left: xOf(tone) }} />
      {marks.map((f, i) => (
        <div key={i} className="psk-wf-mark sub" style={{ left: xOf(f) }} />
      ))}
      <div className="psk-wf-scale">
        {[500, 1000, 1500, 2000, 2500].map((f) => (
          <span key={f} style={{ left: xOf(f) }}>
            {f}
          </span>
        ))}
      </div>
    </div>
  );
}

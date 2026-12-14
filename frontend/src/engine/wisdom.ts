import { lang } from "../i18n";
// FFTW-wisdom van de engine: bij de eerste start (of na een update van de DSP)
// rekent de engine een paar minuten FFT-plannen voor. De engine meldt de stap
// via frame 0x15 [fase][status-tekst]; hier maken we er een voortgang van.

/** 0 = niets, 1 = bezig, 2 = klaar, 3 = mislukt */
export interface WisdomState {
  phase: number;
  status: string;
  /** geschatte voortgang 0…1 (alleen tijdens fase 1) */
  progress: number;
}

const MAX = 262144;

// Volgorde en geschatte kosten van de stappen, zoals in wisdom.c van WDSP:
// eerst complex (vooruit, achteruit, achteruit N+1) voor 64…262144, daarna
// reëel (vooruit, invers). Kosten ≈ N·log2(N); N+1 is geen macht van 2 en duurt langer.
interface Step {
  kind: string;
  size: number;
  w: number;
}
const STEPS: Step[] = (() => {
  const s: Step[] = [];
  const cost = (n: number) => n * Math.log2(n);
  for (let n = 64; n <= MAX; n *= 2) {
    s.push({ kind: "COMPLEX FORWARD", size: n, w: cost(n) });
    s.push({ kind: "COMPLEX BACKWARD", size: n, w: cost(n) });
    s.push({ kind: "COMPLEX BACKWARD", size: n + 1, w: 3 * cost(n) });
  }
  for (let n = 64; n <= MAX; n *= 2) {
    s.push({ kind: "REAL FORWARD", size: n, w: 0.5 * cost(n) });
    s.push({ kind: "REAL INVERSE", size: n, w: 0.5 * cost(n) });
  }
  return s;
})();
const TOTAL = STEPS.reduce((a, b) => a + b.w, 0);

/** Geschatte voortgang uit de statustekst ("Planning REAL    FORWARD  FFT size 4096"). */
export function wisdomProgress(status: string): number {
  if (/complete/i.test(status)) return 1;
  const m = /Planning\s+(COMPLEX|REAL)\s+(FORWARD|BACKWARD|INVERSE)\s+FFT size\s+(\d+)/i.exec(status);
  if (!m) return 0;
  const kind = `${m[1].toUpperCase()} ${m[2].toUpperCase()}`;
  const size = Number(m[3]);
  const i = STEPS.findIndex((s) => s.kind === kind && s.size === size);
  if (i < 0) return 0;
  let done = 0;
  for (let k = 0; k < i; k++) done += STEPS[k].w;
  // halverwege de huidige stap
  return Math.min(0.99, (done + STEPS[i].w / 2) / TOTAL);
}

export function parseWisdomFrame(buf: ArrayBuffer): WisdomState | null {
  const u = new Uint8Array(buf);
  if (u.length < 2 || u[0] !== 0x15) return null;
  const status = new TextDecoder().decode(u.subarray(2)).trim();
  return { phase: u[1], status, progress: u[1] === 2 ? 1 : wisdomProgress(status) };
}

/** Leesbare stap in het Nederlands. */
export function wisdomStep(status: string): string {
  const m = /Planning\s+(COMPLEX|REAL)\s+(FORWARD|BACKWARD|INVERSE)\s+FFT size\s+(\d+)/i.exec(status);
  if (!m) return status;
  if (lang === "de") {
    const art = m[1].toUpperCase() === "COMPLEX" ? "komplexe" : "reelle";
    const dir = { FORWARD: "Vorwärts", BACKWARD: "Rückwärts", INVERSE: "inverse" }[m[2].toUpperCase()] ?? "";
    return `${art} ${dir}-FFT, ${Number(m[3]).toLocaleString("de-DE")} Punkte`;
  }
  if (lang === "en") return `${m[1].toLowerCase()} ${m[2].toLowerCase()} FFT, ${Number(m[3]).toLocaleString("en-GB")} points`;
  const kind = m[1].toUpperCase() === "COMPLEX" ? "complexe" : "reële";
  const dir = { FORWARD: "voorwaartse", BACKWARD: "achterwaartse", INVERSE: "inverse" }[m[2].toUpperCase()] ?? "";
  return `${kind} ${dir} FFT, ${Number(m[3]).toLocaleString("nl-NL")} punten`;
}

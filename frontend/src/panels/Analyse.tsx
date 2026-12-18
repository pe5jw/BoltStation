// Decoder → Analyse: wat zit er in de doorlaatband bij USB/LSB/AM/FM?
// Spectrum + mini-waterval, meters, signaalherkenning (klik = naar de juiste decoder),
// SSB-afstemhulp en de bandbreedte van het tegenstation.

import { useEffect, useRef, useState } from "react";
import { specColors, wfPixel } from "../engine/specColors";
import { AudioAnalyser, wideAnalysis, type AnalyseFrame, type AnalyseResult, type Component, kindLabel } from "../engine/analyse";
import { type BandwidthSpectrum, type EngineClient, type EngineState, isTauri } from "../engine/client";
import { hellTone, pskTone, selectDigSub, sstvSide } from "../engine/digmode";
import { useEngine, useSignal } from "../engine/hooks";
import { loadPsk, savePsk } from "../engine/psk";
import { loadRtty, rttyRfOffsets, saveRtty } from "../engine/rtty";
import { identify, resampleFor, type SigCandidate, type SigFamily, type SigIdResult } from "../engine/sigid";

import { encodeWav, stopTxAudio } from "../engine/txaudio";
import { T } from "../i18n";
const WF_ROWS = 90;
/** Hoe lang de S-meter-grafiek terugkijkt (s). */
const SM_SECONDS = 60;

/** Filter van de engine als audio-bereik [laag, hoog] in Hz (positief). */
export function audioFilter(s: Pick<EngineState, "mode" | "filterLowHz" | "filterHighHz">): [number, number] {
  const lo = s.filterLowHz;
  const hi = s.filterHighHz;
  if (s.mode === "LSB" || s.mode === "DIGL" || s.mode === "CWL") return [Math.max(0, -hi), Math.max(0, -lo)];
  if (s.mode === "USB" || s.mode === "DIGU" || s.mode === "CWU") return [Math.max(0, lo), Math.max(0, hi)];
  return [0, Math.max(Math.abs(lo), Math.abs(hi))];
}

/** S-eenheden uit dBm (S9 = −73 dBm, 6 dB per S). */
function sUnits(dbm: number): string {
  if (dbm >= -73) return `S9+${Math.round(dbm + 73)}`;
  return `S${Math.max(0, Math.round(9 + (dbm + 73) / 6))}`;
}

/** RF-frequentie van een audiotoon (alleen zijbandmodes). */
function rfOf(s: EngineState, audioHz: number): number | null {
  if (s.mode === "USB") return s.vfoHz + audioHz;
  if (s.mode === "LSB") return s.vfoHz - audioHz;
  return null;
}

/** Naar de decoder die bij dit signaal hoort, met het signaal op de goede plek. */
async function openDecoder(engine: EngineClient, s: EngineState, c: Component) {
  const rf = rfOf(s, c.hz);
  if (rf == null) return;
  switch (c.kind) {
    case "cw":
    case "carrier":
      await engine.setMode(s.mode === "LSB" ? "CWL" : "CWU");
      await engine.setVfo(Math.round(rf));
      return;
    case "rtty": {
      const cur = loadRtty();
      if (c.shiftHz && c.baud && (Math.abs(cur.shiftHz - c.shiftHz) > 10 || cur.baud !== c.baud))
        saveRtty({ ...cur, shiftHz: c.shiftHz, baud: c.baud });
      await selectDigSub(engine, "DIGL", "rtty");
      const rt = rttyRfOffsets("DIGL");
      if (rt) await engine.setVfo(Math.round(rf - rt.center));
      return;
    }
    case "psk31":
      await selectDigSub(engine, "DIGU", "psk");
      await engine.setVfo(Math.round(rf - pskTone.get()));
      return;
    case "ft8":
    case "ft4":
      await selectDigSub(engine, "DIGU", c.kind);
      return;
  }
}

/** RF van een audiotoon in elke zijbandmode (ook DIG en CW). */
function rfAny(s: EngineState, audioHz: number): number | null {
  if (s.mode === "USB" || s.mode === "DIGU" || s.mode === "CWU") return s.vfoHz + audioHz;
  if (s.mode === "LSB" || s.mode === "DIGL" || s.mode === "CWL") return s.vfoHz - audioHz;
  return null;
}

/** Herkenningsduur (s) en de breedband-instellingen. */
const ID_SECONDS = 8;
const WIDE_LO = 100;
const WIDE_HI = 10_000;
/** Het signaal komt in het midden van het breedbandfilter. */
const WIDE_CENTER = (WIDE_LO + WIDE_HI) / 2;

function familyLabel(f: SigFamily) {
  switch (f) {
    case "amateur": return T("amateur");
    case "utility": return T("utility");
    case "militair": return T("militair");
    case "radar": return T("radar");
    case "omroep": return T("omroep");
    default: return T("onbekend");
  }
}

/** Naar de BoltStation-decoder voor een herkend signaal, met het signaal op de juiste plek. */
async function openSigDecoder(engine: EngineClient, s: EngineState, c: SigCandidate, res: SigIdResult) {
  const f = res.features;
  if (!f) return;
  const rf = rfAny(s, f.hz);
  if (rf == null) return;
  switch (c.decoder) {
    case "rtty": {
      const cur = loadRtty();
      const baud = [45.45, 50, 75].find((b) => Math.abs(f.baud - b) < b * 0.06) ?? cur.baud;
      if (f.shiftHz && (Math.abs(cur.shiftHz - f.shiftHz) > 10 || cur.baud !== baud)) saveRtty({ ...cur, shiftHz: Math.round(f.shiftHz), baud });
      await selectDigSub(engine, "DIGL", "rtty");
      const rt = rttyRfOffsets("DIGL");
      if (rt) await engine.setVfo(Math.round(rf - rt.center));
      return;
    }
    case "psk": {
      const b = f.baud;
      const q = /^QPSK/.test(c.name);
      const id = b > 90 ? "bpsk125" : b > 45 ? "bpsk63" : q ? "qpsk31" : "bpsk31";
      const cur = loadPsk();
      if (cur.mode !== id) savePsk({ ...cur, mode: id as typeof cur.mode });
      await selectDigSub(engine, "DIGU", "psk");
      await engine.setVfo(Math.round(rf - pskTone.get()));
      return;
    }
    case "hell":
      await selectDigSub(engine, "DIGU", "hell");
      await engine.setVfo(Math.round(rf - hellTone.get()));
      return;
    case "sstv": {
      await selectDigSub(engine, "DIGU", "sstv");
      const side = sstvSide(rf);
      if (engine.state.get()?.mode !== side) await engine.setMode(side);
      await engine.setVfo(Math.round(side === "DIGU" ? rf - 1900 : rf + 1900));
      return;
    }
    case "ft8":
      await selectDigSub(engine, "DIGU", "ft8");
      return;
    case "cw":
      await engine.setMode(s.mode === "LSB" || s.mode === "DIGL" ? "CWL" : "CWU");
      await engine.setVfo(Math.round(rf));
      return;
  }
}

function canOpen(c: Component, s: EngineState | null) {
  if (!s || (s.mode !== "USB" && s.mode !== "LSB")) return false;
  return c.kind === "cw" || c.kind === "carrier" || c.kind === "rtty" || c.kind === "psk31" || c.kind === "ft8" || c.kind === "ft4";
}

export function AnalysePanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const rx = useSignal(engine.rxMeters);
  const connected = state?.status === "Connected";
  const [frame, setFrame] = useState<AnalyseFrame | null>(null);
  const [res, setRes] = useState<AnalyseResult | null>(null);
  const specRef = useRef<HTMLCanvasElement>(null);
  const wfRef = useRef<HTMLCanvasElement>(null);
  const smRef = useRef<HTMLCanvasElement>(null);
  const anRef = useRef<AudioAnalyser | null>(null);
  const resRef = useRef<AnalyseResult | null>(null);
  resRef.current = res;
  const stateRef = useRef(state);
  stateRef.current = state;
  const smHist = useRef<{ t: number; dbm: number }[]>([]);

  // ---- ringbuffer met de laatste seconden RX-audio (voor de signaalherkenning) ----
  const RING_S = 12;
  const ring = useRef<{ buf: Float32Array; pos: number; fill: number; rate: number }>({ buf: new Float32Array(0), pos: 0, fill: 0, rate: 0 });
  const ringPush = (x: Float32Array, rate: number) => {
    const r = ring.current;
    if (r.rate !== rate) {
      r.buf = new Float32Array(rate * RING_S);
      r.pos = 0;
      r.fill = 0;
      r.rate = rate;
    }
    for (let i = 0; i < x.length; i++) {
      r.buf[r.pos] = x[i];
      if (++r.pos === r.buf.length) r.pos = 0;
    }
    r.fill = Math.min(r.buf.length, r.fill + x.length);
  };
  const ringLast = (sec: number): Float32Array | null => {
    const r = ring.current;
    const n = Math.floor(sec * r.rate);
    if (!r.rate || r.fill < n) return null;
    const out = new Float32Array(n);
    let k = (r.pos - n + r.buf.length) % r.buf.length;
    for (let i = 0; i < n; i++) {
      out[i] = r.buf[k];
      if (++k === r.buf.length) k = 0;
    }
    return out;
  };

  // ---- signaalherkenning ----
  /** gekozen audiofrequentie (klik in het spectrum), anders het sterkste signaal */
  const [focusHz, setFocusHz] = useState<number | null>(null);
  const focusRef = useRef<number | null>(null);
  focusRef.current = focusHz;
  const [idBusy, setIdBusy] = useState<number | null>(null); // seconden nog te gaan, 0 = rekenen
  const [idRes, setIdRes] = useState<(SigIdResult & { wide: boolean; rate: number; rf: number | null }) | null>(null);
  const idWait = useRef<{ until: number } | null>(null);
  const runId = (x: Float32Array, rate: number) => {
    const wide = !!anRef.current?.wide;
    setIdBusy(0);
    // even de interface laten bijwerken; het rekenen duurt een paar honderd ms
    window.setTimeout(() => {
      try {
        const r = resampleFor(x, rate, wide);
        const s = stateRef.current;
        const focus = focusRef.current ?? (wideRef.current ? WIDE_CENTER : undefined);
        const res = identify(r.data, r.rate, { focusHz: focus ?? undefined, band: wide ? [WIDE_LO, WIDE_HI] : undefined });
        setIdRes({ ...res, wide, rate: r.rate, rf: s && res.features ? rfAny(s, res.features.hz) : null });
      } finally {
        setIdBusy(null);
      }
    }, 30);
  };
  const recognise = () => {
    // een opname die klaarstaat, gaat voor; anders de laatste seconden live audio
    if (sample && !rec.current) {
      const n = Math.min(sample.data.length, Math.floor(20 * sample.rate));
      runId(sample.data.subarray(0, n), sample.rate);
      return;
    }
    const x = ringLast(ID_SECONDS);
    if (x) runId(x, ring.current.rate);
    else {
      idWait.current = { until: 0 };
      setIdBusy(ID_SECONDS);
    }
  };

  // ---- breedband-analyse: DIGU met 10 kHz filter, het signaal in het midden, TX geblokkeerd ----
  type Saved = { mode: EngineState["mode"]; lo: number; hi: number; vfo: number; af: number | undefined };
  const [wide, setWide] = useState<{ saved: Saved; rf: number; quiet: boolean } | null>(null);
  const wideRef = useRef(wide);
  wideRef.current = wide;
  const [quiet, setQuiet] = useState(() => localStorage.getItem("boltstation.wideQuiet") === "1");
  const [wideErr, setWideErr] = useState<string | null>(null);
  const [iq, setIq] = useState<BandwidthSpectrum | null>(null);
  const iqRef = useRef<HTMLCanvasElement>(null);
  /** RF van het signaal dat we breed willen bekijken */
  const wideTarget = (s: EngineState): number => {
    const f = focusRef.current;
    if (f != null) {
      const rf = rfAny(s, f);
      if (rf != null) return rf;
    }
    const comps = (resRef.current?.components ?? []).filter((c) => c.kind !== "voice");
    const best = comps.sort((a, b) => b.snrDb - a.snrDb)[0];
    if (best) {
      const rf = rfAny(s, best.hz);
      if (rf != null) return rf;
    }
    const [lo, hi] = audioFilter(s);
    return rfAny(s, (lo + hi) / 2) ?? s.vfoHz;
  };
  const enterWide = async () => {
    const s = stateRef.current;
    if (!s || wideRef.current) return;
    setWideErr(null);
    const saved: Saved = { mode: s.mode, lo: s.filterLowHz, hi: s.filterHighHz, vfo: s.vfoHz, af: s.rxAfGainDb };
    const rf = wideTarget(s);
    engine.txLock.set(T("Zenden geblokkeerd: breedband-analyse loopt"));
    stopTxAudio();
    if (engine.mox.get().mox || engine.mox.get().tun) {
      await engine.setMox(false).catch(() => {});
      await engine.setTun(false).catch(() => {});
    }
    setWide({ saved, rf, quiet });
    wideAnalysis.set(true);
    setFocusHz(null);
    setIdRes(null);
    try {
      if (s.mode !== "DIGU") await engine.setMode("DIGU");
      await engine.setFilter(WIDE_LO, WIDE_HI);
      await engine.setVfo(Math.round(rf - WIDE_CENTER));
      if (quiet && saved.af != null) await engine.setAfGain(saved.af - 20);
      anRef.current?.setWide(true);
      ring.current.fill = 0;
    } catch (e) {
      setWideErr(String((e as Error).message ?? e));
    }
  };
  const exitWide = async () => {
    const w = wideRef.current;
    if (!w) return;
    setWide(null);
    wideAnalysis.set(false);
    setIq(null);
    anRef.current?.setWide(false);
    ring.current.fill = 0;
    try {
      const sv = w.saved;
      if (engine.state.get()?.mode !== sv.mode) await engine.setMode(sv.mode);
      await engine.setFilter(sv.lo, sv.hi);
      await engine.setVfo(sv.vfo);
      if (w.quiet && sv.af != null) await engine.setAfGain(sv.af);
    } catch (e) {
      setWideErr(String((e as Error).message ?? e));
    } finally {
      engine.txLock.set(null);
    }
  };
  // bij het verlaten van het tabblad alles terugzetten
  const exitRef = useRef(exitWide);
  exitRef.current = exitWide;
  useEffect(() => () => void exitRef.current(), []);
  // zendt er toch iets (bv. via TCI), dan meteen weer uit
  const mox = useSignal(engine.mox);
  useEffect(() => {
    if (wide && (mox.mox || mox.tun)) {
      void engine.setMox(false).catch(() => {});
      void engine.setTun(false).catch(() => {});
    }
  }, [wide, mox.mox, mox.tun]); // eslint-disable-line react-hooks/exhaustive-deps
  // IQ-spectrum (±12 kHz rond de VFO) zolang breedband aanstaat
  useEffect(() => {
    if (!wide) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await engine.bandwidthSpectrum(-12_000, 12_000);
        if (alive) setIq(r);
      } catch {
        if (alive) setIq(null);
      }
    };
    void tick();
    const t = window.setInterval(tick, 400);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [wide, engine]);
  useEffect(() => drawIq(), [iq]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- sample opnemen en afspelen (de ontvangen audio, alleen lokaal) ----
  const MAX_REC_S = 60;
  const rec = useRef<{ chunks: Float32Array[]; len: number; rate: number } | null>(null);
  const [sample, setSample] = useState<{ data: Float32Array; rate: number } | null>(null);
  const [recSec, setRecSec] = useState<number | null>(null); // seconden tijdens opnemen
  const play = useRef<{ ctx: AudioContext; timer: number } | null>(null);
  const [playSec, setPlaySec] = useState<number | null>(null);
  const playing = playSec !== null;
  const stopRec = () => {
    const r = rec.current;
    rec.current = null;
    setRecSec(null);
    if (!r || !r.len) return;
    const data = new Float32Array(r.len);
    let o = 0;
    for (const c of r.chunks) {
      data.set(c, o);
      o += c.length;
    }
    setSample({ data, rate: r.rate });
  };
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null);
  /** Opname als WAV bewaren: desktop-app → <data>/recordings, browser → downloaden. */
  const saveWav = async () => {
    if (!sample) return;
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const name = `analyse-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.wav`;
    const wav = encodeWav(sample.data, sample.rate);
    try {
      if (isTauri()) {
        const { invoke } = await import("@tauri-apps/api/core");
        const path = await invoke<string>("recording_save", wav, { headers: { name } });
        setSaved({ ok: true, text: T("Opgeslagen: {0}", path) });
      } else {
        const url = URL.createObjectURL(new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        setSaved({ ok: true, text: T("Gedownload: {0}", name) });
      }
    } catch (e) {
      setSaved({ ok: false, text: String((e as Error).message ?? e) });
    }
  };
  const openRecDir = async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("recordings_open_dir").catch((e) => setSaved({ ok: false, text: String(e) }));
  };
  const startRec = () => {
    setSaved(null);
    stopPlay();
    rec.current = { chunks: [], len: 0, rate: 0 };
    setRecSec(0);
  };
  const stopPlay = () => {
    const p = play.current;
    play.current = null;
    setPlaySec(null);
    if (!p) return;
    window.clearInterval(p.timer);
    void p.ctx.close();
    anRef.current?.reset();
  };
  const startPlay = () => {
    if (!sample) return;
    stopPlay();
    const ctx = new AudioContext();
    const buf = ctx.createBuffer(1, sample.data.length, sample.rate);
    buf.copyToChannel(new Float32Array(sample.data), 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    anRef.current?.reset();
    // de analyse volgt het afspelen: de opname wordt opnieuw geanalyseerd
    let fed = 0;
    const t0 = ctx.currentTime + 0.05;
    src.start(t0);
    const timer = window.setInterval(() => {
      const upto = Math.min(sample.data.length, Math.floor((ctx.currentTime - t0) * sample.rate));
      if (upto > fed) {
        anRef.current?.push(sample.data.subarray(fed, upto), sample.rate);
        fed = upto;
      }
      setPlaySec(Math.max(0, fed / sample.rate));
      if (fed >= sample.data.length) stopPlay();
    }, 20);
    play.current = { ctx, timer };
    setPlaySec(0);
  };
  const recRef = useRef(stopRec);
  recRef.current = stopRec;
  useEffect(() => () => {
    rec.current = null;
    if (play.current) {
      window.clearInterval(play.current.timer);
      void play.current.ctx.close();
    }
  }, []);

  // analyse draait alleen zolang dit tabblad open is
  useEffect(() => {
    const an = new AudioAnalyser();
    anRef.current = an;
    let lastUi = 0;
    an.onFrame = (f) => {
      draw(f);
      const now = performance.now();
      if (now - lastUi > 250) {
        lastUi = now;
        setFrame(f);
      }
    };
    an.onResult = (r) => setRes(r);
    let lastSec = -1;
    const off = engine.onRxAudio((s, rate) => {
      const r = rec.current;
      if (r) {
        if (!r.rate) r.rate = rate;
        if (r.rate === rate) {
          r.chunks.push(s.slice());
          r.len += s.length;
        }
        const sec = Math.floor(r.len / r.rate);
        if (sec !== lastSec) {
          lastSec = sec;
          setRecSec(sec);
        }
        if (r.len >= MAX_REC_S * r.rate) recRef.current();
      }
      // tijdens het afspelen van een opname analyseren we die, niet de live audio
      if (!play.current) an.push(s, rate);
      ringPush(s, rate);
      if (idWait.current) {
        const left = ID_SECONDS - ring.current.fill / rate;
        if (left <= 0) {
          idWait.current = null;
          const x = ringLast(ID_SECONDS);
          if (x) runId(x, rate);
        } else setIdBusy(Math.ceil(left));
      }
    });
    return () => {
      off();
      anRef.current = null;
    };
  }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps

  // filter doorgeven; bij een andere frequentie of mode opnieuw beginnen
  const fKey = state ? `${state.mode}` : "";
  useEffect(() => {
    anRef.current?.reset();
    setRes(null);
    ring.current.fill = 0;
  }, [fKey]);
  useEffect(() => {
    anRef.current?.tuner.reset();
    anRef.current?.bw.reset();
    ring.current.fill = 0;
  }, [state?.vfoHz]);
  useEffect(() => {
    if (state && anRef.current) anRef.current.filter = audioFilter(state);
  }, [state?.mode, state?.filterLowHz, state?.filterHighHz]); // eslint-disable-line react-hooks/exhaustive-deps

  // S-meter-geschiedenis
  useEffect(() => {
    if (!rx) return;
    const now = Date.now();
    const h = smHist.current;
    if (h.length && now - h[h.length - 1].t < 200) return;
    h.push({ t: now, dbm: rx.signalAv });
    while (h.length && now - h[0].t > SM_SECONDS * 1000) h.shift();
    drawSm();
  }, [rx]); // eslint-disable-line react-hooks/exhaustive-deps

  function fmaxFor(f: AnalyseFrame): number {
    const s = stateRef.current;
    const hi = s ? audioFilter(s)[1] : 3000;
    return Math.min(f.rate / 2 - 50, wideRef.current ? 10_500 : 6000, Math.max(3000, Math.ceil((hi + 400) / 500) * 500));
  }

  const fmaxRef = useRef(3000);
  function draw(f: AnalyseFrame) {
    const fmax = fmaxFor(f);
    fmaxRef.current = fmax;
    const s = stateRef.current;
    const filt = s ? audioFilter(s) : null;
    const floor = f.noiseDb - 10;
    const top = Math.max(floor + 50, ...Array.from(f.peak.subarray(0, Math.ceil(fmax / f.binHz)))) + 5;
    const norm = (v: number) => (v - floor) / (top - floor);

    const c = specRef.current;
    const g = c?.getContext("2d");
    if (c && g) {
      const W = c.width;
      const H = c.height;
      const x = (hz: number) => (hz / fmax) * W;
      g.fillStyle = "#0b0f14";
      g.fillRect(0, 0, W, H);
      if (filt) {
        g.fillStyle = "rgba(255,196,0,0.10)";
        g.fillRect(x(filt[0]), 0, x(filt[1]) - x(filt[0]), H);
      }
      g.strokeStyle = "#1c2733";
      g.fillStyle = "#5b6b7c";
      g.font = `${Math.round(10 * (window.devicePixelRatio || 1))}px sans-serif`;
      for (let hz = 500; hz < fmax; hz += 500) {
        g.beginPath();
        g.moveTo(x(hz), 0);
        g.lineTo(x(hz), H);
        g.stroke();
        if (hz % 1000 === 0) g.fillText(`${hz / 1000}k`, x(hz) + 2, H - 3);
      }
      const n = Math.min(f.spec.length, Math.ceil(fmax / f.binHz) + 1);
      const line = (arr: Float32Array, col: string) => {
        g.strokeStyle = col;
        g.beginPath();
        for (let k = 0; k < n; k++) {
          const y = H - Math.max(0, Math.min(1, norm(arr[k]))) * H;
          if (k === 0) g.moveTo(x(k * f.binHz), y);
          else g.lineTo(x(k * f.binHz), y);
        }
        g.stroke();
      };
      line(f.peak, "rgba(120,160,200,0.45)");
      line(f.spec, "#4fd1ff");
      // ruisvloer
      g.strokeStyle = "rgba(255,255,255,0.15)";
      g.setLineDash([3, 4]);
      const yn = H - norm(f.noiseDb) * H;
      g.beginPath();
      g.moveTo(0, yn);
      g.lineTo(W, yn);
      g.stroke();
      g.setLineDash([]);
      // herkende signalen
      const r = resRef.current;
      if (r) {
        g.fillStyle = "#ffc400";
        for (const comp of r.components) {
          if (comp.kind === "voice") continue;
          const cx = x(comp.hz);
          g.fillRect(cx - 1, 0, 2, 8);
          g.fillText(kindLabel(comp).split(" ")[0], cx + 3, 10 * (window.devicePixelRatio || 1));
        }
      }
      // gekozen signaal (klik)
      const fz = focusRef.current;
      if (fz != null) {
        g.strokeStyle = "#ff7ab6";
        g.setLineDash([4, 3]);
        g.beginPath();
        g.moveTo(x(fz), 0);
        g.lineTo(x(fz), H);
        g.stroke();
        g.setLineDash([]);
      }
    }

    // mini-waterval: één regel per frame, naar beneden schuiven
    const w = wfRef.current;
    const wg = w?.getContext("2d");
    if (w && wg) {
      const W = w.width;
      const H = w.height;
      wg.drawImage(w, 0, 0, W, H - 1, 0, 1, W, H - 1);
      const row = wg.createImageData(W, 1);
      const ownColors = specColors().decoder;
      for (let px = 0; px < W; px++) {
        const k = Math.min(f.raw.length - 1, Math.round(((px / W) * fmax) / f.binHz));
        const t = Math.max(0, Math.min(1, norm(f.raw[k])));
        if (ownColors) {
          wfPixel(row.data, px, t);
          continue;
        }
        row.data[px * 4] = Math.round(255 * Math.min(1, t * 2 - 0.6 > 0 ? t * 2 - 0.6 : 0));
        row.data[px * 4 + 1] = Math.round(255 * Math.min(1, t * 1.4));
        row.data[px * 4 + 2] = Math.round(80 + 175 * t);
        row.data[px * 4 + 3] = 255;
      }
      wg.putImageData(row, 0, 0);
    }
  }

  function drawIq() {
    const c = iqRef.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    {
      const dpr = window.devicePixelRatio || 1;
      const r = c.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
    const W = c.width;
    const H = c.height;
    g.fillStyle = "#0b0f14";
    g.fillRect(0, 0, W, H);
    const sp = iq;
    if (!sp || !sp.available || !sp.bins?.length) return;
    const lin = sp.bins.every((v) => v >= 0) && Math.max(...sp.bins) > 1000;
    const vals = lin ? sp.bins.map((v) => 10 * Math.log10(v + 1e-12)) : sp.bins;
    const sorted = [...vals].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.1)] - 6;
    const hi = Math.max(lo + 30, sorted[sorted.length - 1] + 3);
    const span = 24_000;
    const x = (off: number) => ((off + span / 2) / span) * W;
    const first = sp.centerHz - ((vals.length - 1) / 2) * sp.hzPerBin;
    // doorlaatband en midden
    g.fillStyle = "rgba(255,196,0,0.10)";
    g.fillRect(x(WIDE_LO), 0, x(WIDE_HI) - x(WIDE_LO), H);
    g.strokeStyle = "#1c2733";
    g.fillStyle = "#5b6b7c";
    g.font = `${Math.round(10 * (window.devicePixelRatio || 1))}px sans-serif`;
    for (let k = -12; k <= 12; k += 2) {
      g.beginPath();
      g.moveTo(x(k * 1000), 0);
      g.lineTo(x(k * 1000), H);
      g.stroke();
      if (k % 4 === 0) g.fillText(`${k > 0 ? "+" : ""}${k}k`, x(k * 1000) + 2, H - 3);
    }
    g.strokeStyle = "#ff7ab6";
    g.beginPath();
    g.moveTo(x(WIDE_CENTER), 0);
    g.lineTo(x(WIDE_CENTER), H);
    g.stroke();
    g.strokeStyle = "#4fd1ff";
    g.beginPath();
    vals.forEach((v, i) => {
      const px = x(first + i * sp.hzPerBin);
      const py = H - Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * H;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.stroke();
  }

  function drawSm() {
    const c = smRef.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const W = c.width;
    const H = c.height;
    g.fillStyle = "#0b0f14";
    g.fillRect(0, 0, W, H);
    const lo = -127; // S1
    const hi = -33; // S9+40
    const y = (dbm: number) => H - ((Math.max(lo, Math.min(hi, dbm)) - lo) / (hi - lo)) * H;
    g.strokeStyle = "#1c2733";
    for (const d of [-121, -109, -97, -85, -73, -53]) {
      g.beginPath();
      g.moveTo(0, y(d));
      g.lineTo(W, y(d));
      g.stroke();
    }
    const h = smHist.current;
    if (h.length < 2) return;
    const now = Date.now();
    g.strokeStyle = "#7ee787";
    g.beginPath();
    h.forEach((p, i) => {
      const px = W - ((now - p.t) / (SM_SECONDS * 1000)) * W;
      if (i === 0) g.moveTo(px, y(p.dbm));
      else g.lineTo(px, y(p.dbm));
    });
    g.stroke();
  }

  // canvasgrootte volgt het element
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      for (const c of [specRef.current, wfRef.current, smRef.current]) {
        if (!c) continue;
        const r = c.getBoundingClientRect();
        const w = Math.max(1, Math.round(r.width * dpr));
        const h = Math.max(1, Math.round(r.height * dpr));
        if (c.width !== w || c.height !== h) {
          c.width = w;
          c.height = h;
        }
      }
    });
    for (const c of [specRef.current, wfRef.current, smRef.current]) if (c) ro.observe(c);
    return () => ro.disconnect();
  }, []);

  const mode = state?.mode;
  const sideband = mode === "USB" || mode === "LSB";
  const tune = res?.tune;
  const bw = res?.bandwidth;
  const correction = tune && state ? (mode === "LSB" ? -tune.offsetHz : tune.offsetHz) : 0;
  const filt = state ? audioFilter(state) : null;

  return (
    <div className="analyse">
      {!connected && <p className="dim">{T("Niet verbonden met de radio.")}</p>}
      <div className="an-specwrap">
        <canvas
          ref={specRef}
          className="an-spec an-pick"
          title={T("Klik op een signaal om het te kiezen voor herkenning en breedband-analyse")}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const hz = Math.round(((e.clientX - r.left) / r.width) * fmaxRef.current);
            setFocusHz((cur) => (cur != null && Math.abs(cur - hz) < fmaxRef.current / 80 ? null : hz));
          }}
        />
        <canvas ref={wfRef} className="an-wf" style={{ height: WF_ROWS }} />
      </div>

      <div className="row wrap an-meters">
        <span title={T("Signaal tegenover de ruis, gemeten binnen je ontvangstfilter")}>
          {T("SNR")}{" "}<b>{frame ? T("{0} dB", frame.snrDb > -20 ? frame.snrDb.toFixed(0) : "–") : "–"}</b>
        </span>
        <span className="dim" title={T("Ruisvloer van de audio (dB t.o.v. volle schaal per bin)")}>
          {T("ruis")}{" "}{frame ? T("{0} dB", frame.noiseDb.toFixed(0)) : "–"}
        </span>
        <span title={T("Audioniveau van de demodulator")}>
          {T("audio")}{" "}
          <span className="an-bar">
            <span style={{ width: `${frame ? Math.max(0, Math.min(100, (frame.peakDb + 40) * 2.5)) : 0}%` }} className={frame?.clipping ? "clip" : ""} />
          </span>
          {frame?.clipping && <b className="an-clip"> {T("overstuurd")}</b>}
        </span>
        <span className="an-sample">
          {recSec === null ? (
            <button className="ghost" disabled={!connected || playing} onClick={startRec} title={T("De ontvangen audio opnemen (max. {0} s)", MAX_REC_S)}>
              {T("● opnemen")}
            </button>
          ) : (
            <button className="on" onClick={stopRec} title={T("Opname stoppen")}>
              {T("■ stop (")}{recSec} s)
            </button>
          )}
          {!playing ? (
            <button className="ghost" disabled={!sample || recSec !== null} onClick={startPlay} title={T("Opname afspelen; de analyse toont dan de opname")}>
              {T("▶ afspelen")}{sample ? ` (${(sample.data.length / sample.rate).toFixed(1)} s)` : ""}
            </button>
          ) : (
            <button className="on" onClick={stopPlay} title={T("Afspelen stoppen, terug naar live")}>
              {T("■ stop (")}{playSec?.toFixed(0)} s)
            </button>
          )}
          <button className="ghost" disabled={!sample || recSec !== null} onClick={() => void saveWav()} title={isTauri() ? T("Opname bewaren als WAV in de map data/recordings") : T("Opname downloaden als WAV")}>
            {T("💾 WAV")}
          </button>
          {playing && <b className="warn"> {T("opname")}</b>}
          {saved && (
            <span className={saved.ok ? "ok small" : "error"} title={saved.text}>
              {saved.ok ? T("opgeslagen") : saved.text}
              {saved.ok && isTauri() && (
                <>
                  {" "}
                  <button className="ghost small" onClick={() => void openRecDir()}>{T("map openen")}</button>
                </>
              )}
            </span>
          )}
        </span>
        <span title={T("S-meter (gemiddeld)")}>{rx ? T("{0} ({1} dBm)", sUnits(rx.signalAv), rx.signalAv.toFixed(0)) : ""}</span>
        <canvas ref={smRef} className="an-sm" title={T("S-meter, laatste {0} s", SM_SECONDS)} />
      </div>

      <div className="an-section">
        <div className="dim an-head">{T("Signaalherkenning")}</div>
        <div className="row wrap">
          <button disabled={idBusy !== null || (!connected && !sample)} onClick={recognise} title={T("Kenmerken meten over {0} s audio en vergelijken met bekende signalen (digimodes, utility, militair, radar)", ID_SECONDS)}>
            {idBusy === null ? T("🔍 Herken signaal") : idBusy > 0 ? T("verzamelen… {0} s", idBusy) : T("rekenen…")}
          </button>
          {!wide ? (
            <button
              className="ghost"
              disabled={!connected || !state}
              onClick={() => enterWide().catch((e) => setWideErr(String((e as Error)?.message ?? e)))}
              title={T("Tijdelijk naar DIGU met een filter van 10 kHz, het signaal in het midden; zenden is geblokkeerd. Met Klaar gaat alles terug.")}
            >
              {T("⇔ Breedband analyse")}
            </button>
          ) : (
            <button className="on" onClick={() => void exitWide()} title={T("Mode, filter en VFO terugzetten")}>
              {T("✓ Klaar")}
            </button>
          )}
          <label className="small" title={T("Tijdens de breedband-analyse het volume 20 dB lager zetten")}>
            <input
              type="checkbox"
              checked={quiet}
              disabled={!!wide}
              onChange={(e) => {
                setQuiet(e.target.checked);
                localStorage.setItem("boltstation.wideQuiet", e.target.checked ? "1" : "0");
              }}
            />{" "}
            {T("audio zachter")}
          </label>
          {focusHz != null && (
            <span className="dim small">
              {T("gekozen: {0} Hz", focusHz)}{" "}
              <button className="ghost small" onClick={() => setFocusHz(null)}>{T("wissen")}</button>
            </span>
          )}
          {!focusHz && !wide && <span className="dim small">{T("tip: klik in het spectrum op het signaal")}</span>}
        </div>
        {wide && (
          <div className="an-wide">
            <span className="warn small">
              {T("Breedband: DIGU {0}–{1} Hz rond {2} kHz · zenden geblokkeerd", WIDE_LO, WIDE_HI, (wide.rf / 1000).toFixed(2))}
            </span>
            <canvas ref={iqRef} className="an-iq" title={T("IQ-spectrum van de engine, ±12 kHz rond de VFO; geel = wat de audio-analyse ziet")} />
            {iq && !iq.available && <span className="dim small">{T("IQ-spectrum niet beschikbaar")}</span>}
          </div>
        )}
        {wideErr && <span className="error small">{wideErr}</span>}
        {idRes && (
          <div className="an-id">
            {idRes.features && (
              <div className="dim small">
                {T("{0}–{1} Hz, midden {2} Hz", Math.round(idRes.features.lowHz), Math.round(idRes.features.highHz), Math.round(idRes.features.hz))}
                {idRes.rf != null && <> · {T("RF {0} kHz", (idRes.rf / 1000).toFixed(2))}</>}
                {" · "}
                {T("SNR {0} dB", Math.round(idRes.features.snrDb))}
                {idRes.wide && <> · {T("breedband")}</>}
              </div>
            )}
            {idRes.candidates.length === 0 && <span className="dim">{T("geen signaal gevonden")}</span>}
            {idRes.candidates.slice(0, 4).map((c, i) => (
              <div key={i} className={`an-cand ${i === 0 ? "top" : ""}`}>
                <span className={`an-fam an-fam-${c.family}`}>{familyLabel(c.family)}</span>
                <b>{c.name}</b>
                <span className="dim">{Math.round(c.confidence * 100)} %</span>
                <span className="dim small">{c.detail}</span>
                {c.decoder && state && idRes.rf != null && (
                  <button
                    className="ghost small"
                    title={T("Naar de decoder voor dit signaal, met het signaal op de juiste plek")}
                    onClick={async () => {
                      const res = idRes;
                      const s0 = stateRef.current;
                      if (!s0) return;
                      const rf = res.rf!;
                      if (wideRef.current) await exitWide();
                      // na het terugzetten staat de VFO ergens anders: rekenen vanaf de RF
                      const s1 = engine.state.get() ?? s0;
                      const fake = { ...s1, mode: "USB" as const, vfoHz: rf - (res.features?.hz ?? 0) };
                      await openSigDecoder(engine, fake, c, res).catch(() => {});
                    }}
                  >
                    {T("naar decoder")}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {sideband && (
        <div className="an-section">
          <div className="dim an-head">{T("SSB-afstemhulp")}</div>
          {!tune ? (
            <span className="dim">{T("wacht op duidelijke spraak…")}</span>
          ) : Math.abs(tune.offsetHz) <= 15 ? (
            <span>
              <b className="an-good">{T("goed afgestemd")}</b> <span className="dim">({tune.offsetHz > 0 ? "+" : ""}{tune.offsetHz} {T("Hz)")}</span>
            </span>
          ) : (
            <span className="row">
              <span>
                {T("stem zit ongeveer")}{" "}<b>{Math.abs(tune.offsetHz)} {T("Hz te")}{" "}{tune.offsetHz > 0 ? T("hoog") : T("laag")}</b>
              </span>
              <span className={`dim ${tune.confidence < 0.3 ? "an-unsure" : ""}`}>
                {tune.confidence < 0.3 ? T("onzeker") : T("zekerheid {0} %", Math.round(tune.confidence * 100))}
              </span>
              <button
                disabled={!connected || !state}
                title={T("VFO {0}{1} Hz", correction > 0 ? "+" : "", correction)}
                onClick={() => state && void engine.setVfo(state.vfoHz + correction)}
              >
                {T("corrigeer")}{" "}{correction > 0 ? "+" : ""}
                {correction} Hz
              </button>
            </span>
          )}
        </div>
      )}

      {sideband && (
        <div className="an-section">
          <div className="dim an-head">{T("Audio van het tegenstation")}</div>
          {!bw ? (
            <span className="dim">{T("wacht op spraak…")}</span>
          ) : (
            <span>
              <b>
                {bw.lowHz}–{bw.highHz} Hz
              </b>{" "}
              <span className="dim">({((bw.highHz - bw.lowHz) / 1000).toFixed(2).replace(".", ",")} {T("kHz breed)")}</span>
              {bw.limitedByFilter && filt && (
                <span className="dim"> {T("· je filter stopt bij")}{" "}{filt[1]} {T("Hz, het signaal kan breder zijn")}</span>
              )}
              {bw.highHz > 3500 && <span className="dim"> {T("· eSSB")}</span>}
              {bw.lowHz < 120 && <span className="dim"> {T("· veel laag")}</span>}
            </span>
          )}
        </div>
      )}
      {/* onderaan: deze lijst verandert steeds van lengte, zo springen de vaste onderdelen erboven niet mee */}
      <div className="an-section">
        <div className="dim an-head">{T("In de doorlaatband")}</div>
        {!res || res.components.length === 0 ? (
          <span className="dim">{res ? T("niets herkend (alleen ruis?)") : T("meten…")}</span>
        ) : (
          <div className="row wrap">
            {[...res.components].sort((a, b) => a.hz - b.hz).map((c, i) => {
              const ok = canOpen(c, state);
              const range = c.lowHz != null && c.highHz != null ? `${Math.round(c.lowHz)}–${Math.round(c.highHz)} Hz` : `${Math.round(c.hz)} Hz`;
              return (
                <button
                  key={`${c.kind}${i}`}
                  className={`an-chip ${ok ? "" : "ghost"}`}
                  disabled={!ok || !state}
                  title={ok ? T("Naar de decoder voor dit signaal, met het signaal op de juiste plek") : c.kind === "psk63" ? T("PSK63 wordt (nog) niet gedecodeerd") : undefined}
                  onClick={() => state && void openDecoder(engine, state, c).catch(() => {})}
                >
                  <b>{kindLabel(c)}</b> <span className="dim">{range} · {Math.round(c.snrDb)} dB</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

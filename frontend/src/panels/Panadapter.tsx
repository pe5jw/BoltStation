import { applyEngineDisplay, useLowPower } from "../engine/lowpower";
import { passbandHz, type EngineState, type RxMode, type SpotInfo } from "../engine/client";
import { rttyRfOffsets } from "../engine/rtty";
import { digSub, pskTone, setPskTone } from "../engine/digmode";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useEngine, useSignal } from "../engine/hooks";
import { specColors, wfLut, wfPixel } from "../engine/specColors";
import { clickSpot, setSpotsEnabled, spotTitle, useSpots, useSpotsEnabled } from "../engine/spots";
import { useLayout } from "../ui/layout";
import { Slider } from "../ui/Slider";
import type { DisplayFrame } from "../engine/wire";

import { T } from "../i18n";
// Panadapter (spectrum) + waterval op één canvas-paar.
//  - klik = afstemmen, muiswiel = afstemmen met stapgrootte, Shift+wiel = grove stap
//  - zoom-knoppen sturen de spectrale zoom van de engine (/api/rx/zoom)

const SPLIT = 0.4; // standaard deel van de hoogte voor het spectrum
const SPLIT_KEY = "boltstation.panSplit";
const SPLIT_MIN_PX = 40; // spectrum en waterval houden minstens zoveel hoogte
const loadSplit = () => {
  try {
    const v = Number(localStorage.getItem(SPLIT_KEY));
    return v > 0.05 && v < 0.95 ? v : SPLIT;
  } catch {
    return SPLIT;
  }
};


/**
 * Ruisvloer: het 20e percentiel van alle bins. Signalen beslaan maar een klein
 * deel van de bins, dus dit landt op de ruis ernaast en negeert de pieken.
 */
function noiseFloorDb(pan: Float32Array): number | null {
  const v = Array.from(pan).filter((x) => Number.isFinite(x) && x > -250);
  if (v.length < 16) return null;
  v.sort((a, b) => a - b);
  return v[Math.floor(v.length * 0.2)];
}

const NOISE_MARGIN_DB = 0; // vloer op de ruis: ruis valt weg in donkerblauw, signalen springen eruit
const RANGE_KEY = "boltstation.pan.range";
// Snelheid van de waterval in %: 100 = één regel per beeld van de engine
const WF_SPEED_KEY = "boltstation.pan.wfSpeed";
const WF_SPEED_MIN = 10;
const WF_SPEED_MAX = 300;
const loadWfSpeed = () => {
  const v = Number(localStorage.getItem(WF_SPEED_KEY));
  return v >= WF_SPEED_MIN && v <= WF_SPEED_MAX ? v : 100;
};

/** Afstand in pixels waarbinnen je een filterrand pakt. */
const EDGE_HIT_PX = 6;
/** Grootste filterrand die de engine accepteert (Hz t.o.v. de LO). */
const MAX_EDGE_HZ = 10_000;
const MIN_WIDTH_HZ = 50;

/**
 * Nieuwe filtergrenzen na het slepen van één rand naar `hz` (audio-offset t.o.v. de LO).
 *  - AM/SAM/DSB/FM: symmetrisch, beide randen bewegen mee.
 *  - USB/DIGU (en LSB/DIGL gespiegeld): de randen blijven aan hun kant van de draaggolf.
 *  - CW: vrij, maar minimaal 50 Hz breed.
 */
export function dragFilterEdge(mode: RxMode, cur: [number, number], which: "low" | "high", hz: number): [number, number] {
  let [low, high] = cur;
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  if (mode === "AM" || mode === "SAM" || mode === "DSB" || mode === "FM") {
    const half = clamp(Math.abs(hz), MIN_WIDTH_HZ / 2, MAX_EDGE_HZ);
    return [-half, half];
  }
  const lsb = mode === "LSB" || mode === "DIGL";
  const usb = mode === "USB" || mode === "DIGU";
  if (which === "low") low = clamp(hz, usb ? 0 : -MAX_EDGE_HZ, high - MIN_WIDTH_HZ);
  else high = clamp(hz, low + MIN_WIDTH_HZ, lsb ? 0 : MAX_EDGE_HZ);
  return [low, high];
}

/** Labels naast elkaar zonder overlap: elk label krijgt de laagste vrije rij. */
function layoutSpots(spots: SpotInfo[], xOf: (hz: number) => number, maxRows: number) {
  const rows: number[] = [];
  const out: { sp: SpotInfo; x: number; row: number }[] = [];
  for (const sp of [...spots].sort((a, b) => a.freqHz - b.freqHz)) {
    const x = xOf(sp.freqHz);
    const w = sp.call.length * 7 + 10;
    let r = rows.findIndex((end) => end < x - 2);
    if (r < 0) {
      if (rows.length >= maxRows) continue;
      r = rows.length;
      rows.push(0);
    }
    rows[r] = x + w;
    out.push({ sp, x, row: r });
  }
  return out;
}

export function Panadapter({ step, overlay }: { step: number; overlay?: ReactNode }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const wrapRef = useRef<HTMLDivElement>(null);
  // verdeling spectrum/waterval: sleepbaar, onthouden (alleen het TRX-venster heeft een panadapter)
  const [split, setSplit] = useState(loadSplit);
  const saveSplit = (v: number) => {
    setSplit(v);
    try {
      localStorage.setItem(SPLIT_KEY, String(v));
    } catch {
      /* niet erg */
    }
  };
  const specRef = useRef<HTMLCanvasElement>(null);
  const wfRef = useRef<HTMLCanvasElement>(null);
  const lastFrame = useRef<DisplayFrame | null>(null);
  const [range, setRange] = useState<{ floor: number; ceil: number }>(() => {
    try {
      const r = JSON.parse(localStorage.getItem(RANGE_KEY) ?? "");
      if (Number.isFinite(r.floor) && Number.isFinite(r.ceil)) return r;
    } catch {
      /* standaard */
    }
    return { floor: -140, ceil: -50 };
  });
  const [follow, setFollow] = useState(() => localStorage.getItem(RANGE_KEY + ".follow") === "1");
  useEffect(() => {
    localStorage.setItem(RANGE_KEY, JSON.stringify(range));
  }, [range]);
  useEffect(() => {
    localStorage.setItem(RANGE_KEY + ".follow", follow ? "1" : "0");
  }, [follow]);

  const [wfSpeed, setWfSpeed] = useState(loadWfSpeed);
  const wfSpeedRef = useRef(wfSpeed);
  wfSpeedRef.current = wfSpeed;
  useEffect(() => {
    localStorage.setItem(WF_SPEED_KEY, String(wfSpeed));
  }, [wfSpeed]);

  const rangeRef = useRef(range);
  rangeRef.current = range;
  // Zenden: "volg" pauzeert (de ruisvloer in het beeld klopt dan niet) en na het zenden komt
  // direct het bereik van vóór het zenden terug. Daarna nog even wachten tot de ontvanger en
  // de beeldmiddeling weer rustig zijn, pas dan volgt de vloer weer.
  const TX_HOLDOFF_MS = 2500;
  const moxState = useSignal(engine.mox);
  const transmitting = moxState.mox || moxState.tun;
  const txHold = useRef({ tx: false, until: 0, rx: null as { floor: number; ceil: number } | null });
  useEffect(() => {
    const h = txHold.current;
    if (transmitting && !h.tx) {
      h.tx = true;
      h.rx = rangeRef.current;
    } else if (!transmitting && h.tx) {
      h.tx = false;
      h.until = Date.now() + TX_HOLDOFF_MS;
      const rx = h.rx;
      h.rx = null;
      if (rx) setRange(rx);
    }
  }, [transmitting]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Zet de vloer net onder de ruis; het bereik (top − vloer) blijft gelijk. */
  const autoFloor = (smooth: boolean) => {
    const h = txHold.current;
    if (smooth && (h.tx || Date.now() < h.until)) return; // tijdens en net na zenden niet volgen
    const f = lastFrame.current;
    const nf = f && noiseFloorDb(f.pan);
    if (nf == null) return;
    setRange((r) => {
      const target = Math.round(nf - NOISE_MARGIN_DB);
      const floor = smooth ? Math.round(r.floor + (target - r.floor) * 0.3) : target;
      if (floor === r.floor) return r;
      const span = r.ceil - r.floor;
      return { floor, ceil: floor + span };
    });
  };

  useEffect(() => {
    if (!follow) return;
    autoFloor(false);
    const t = window.setInterval(() => autoFloor(true), 1000);
    return () => window.clearInterval(t);
  }, [follow]); // eslint-disable-line react-hooks/exhaustive-deps
  const stateRef = useRef(state);
  stateRef.current = state;
  const notches = useSignal(engine.notches);

  // ---- DX-spots (van BoltCluster of een logger via TCI) ----
  const spotsOn = useSpotsEnabled();
  const { spots, hasSpots } = useSpots(engine, spotsOn);
  const [view, setView] = useState<{ centerHz: number; spanHz: number } | null>(null);
  const [specBox, setSpecBox] = useState<{ top: number; height: number }>({ top: 0, height: 0 });
  const notchesRef = useRef(notches);
  notchesRef.current = notches;

  // Canvas-afmetingen volgen het element (device-pixels; in de zuinige stand schermpixels).
  const saving = useLowPower();
  // zuinige stand ook na (opnieuw) verbinden bij de engine afdwingen
  const connected = state?.status === "Connected";
  useEffect(() => {
    if (connected && saving) void applyEngineDisplay(engine, true);
  }, [connected, saving, engine]);
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      const sc = specRef.current;
      if (sc) setSpecBox((b) => (b.top === sc.offsetTop && b.height === sc.offsetHeight ? b : { top: sc.offsetTop, height: sc.offsetHeight }));
      const dpr = saving ? 1 : window.devicePixelRatio || 1;
      for (const c of [specRef.current, wfRef.current]) {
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
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [saving]);

  useEffect(() => {
    let raf = 0;
    let pending: DisplayFrame | null = null;
    // waterval langzamer dan de beelden: gemiddelde van de beelden tot de volgende regel
    let wfDue = 0;
    let wfSum: Float32Array | null = null;
    let wfCount = 0;
    let wfCenter = 0;
    let wfHzPx = 0;
    const off = engine.onDisplay((f) => {
      if (f.rxId !== 0) return;
      // kopie: de buffer hoort bij het WS-bericht
      pending = { ...f, pan: f.pan.slice(), wf: f.wf.slice() };
      if (!raf) raf = requestAnimationFrame(draw);
    });

    function resample(src: Float32Array, n: number): Float32Array {
      const out = new Float32Array(n);
      const ratio = src.length / n;
      for (let x = 0; x < n; x++) {
        const a = Math.floor(x * ratio);
        const b = Math.max(a + 1, Math.floor((x + 1) * ratio));
        let m = -1e9;
        for (let i = a; i < b && i < src.length; i++) if (src[i] > m) m = src[i];
        out[x] = m;
      }
      return out;
    }

    function draw() {
      raf = 0;
      const f = pending;
      pending = null;
      if (!f) return;
      lastFrame.current = f;
      {
        const span = f.hzPerPixel * f.width;
        setView((v) => (v && v.centerHz === f.centerHz && v.spanHz === span ? v : { centerHz: f.centerHz, spanHz: span }));
      }
      const { floor, ceil } = rangeRef.current;
      const norm = (db: number) => (db - floor) / (ceil - floor);

      // Spectrum
      const sc = specRef.current;
      const sx = sc?.getContext("2d");
      if (sc && sx && f.panValid) {
        const W = sc.width, H = sc.height;
        sx.fillStyle = "#0b0f14";
        sx.fillRect(0, 0, W, H);
        // rasterlijnen per 10 dB
        sx.strokeStyle = "#1c2733";
        sx.lineWidth = 1;
        for (let db = Math.ceil(floor / 10) * 10; db < ceil; db += 10) {
          const y = H - norm(db) * H;
          sx.beginPath();
          sx.moveTo(0, y);
          sx.lineTo(W, y);
          sx.stroke();
        }
        // doorlaatband
        const s = stateRef.current;
        if (s) {
          const hzToX = (hz: number) => ((hz - f.centerHz) / (f.hzPerPixel * f.width) + 0.5) * W;
          const pb = passbandHz(s);
          const x1 = hzToX(pb.low);
          const x2 = hzToX(pb.high);
          sx.fillStyle = "rgba(255,196,0,0.12)";
          sx.fillRect(Math.min(x1, x2), 0, Math.abs(x2 - x1), H);
          // filterranden: sleepbaar met de muis
          sx.strokeStyle = "rgba(255,196,0,0.55)";
          for (const x of [x1, x2]) {
            sx.beginPath();
            sx.moveTo(x, 0);
            sx.lineTo(x, H);
            sx.stroke();
          }
          const xv = hzToX(s.vfoHz);
          if (s.splitEnabled && s.splitTxHz) {
            // split: rode streep waar je zendt
            const xt = hzToX(s.splitTxHz + (rttyRfOffsets(s.mode)?.center ?? 0));
            sx.strokeStyle = "#ff4646";
            sx.lineWidth = 2;
            sx.beginPath();
            sx.moveTo(xt, 0);
            sx.lineTo(xt, H);
            sx.stroke();
            sx.lineWidth = 1;
            sx.fillStyle = "#ff4646";
            // greep bovenaan: de streep is versleepbaar
            sx.beginPath();
            sx.moveTo(xt - 6, 0);
            sx.lineTo(xt + 6, 0);
            sx.lineTo(xt, 8);
            sx.closePath();
            sx.fill();
            sx.font = "11px sans-serif";
            sx.fillText(`TX ${s.splitTxHz > s.vfoHz ? "+" : ""}${((s.splitTxHz - s.vfoHz) / 1000).toFixed(s.splitTxHz % 1000 ? 2 : 1)} kHz`, xt + 7, 12);
          }
          const dsub = digSub.get();
          const isDig = s.mode === "DIGL" || s.mode === "DIGU";
          if (isDig && dsub === "psk") {
            // PSK31: lijn op de gekozen toon
            const x = hzToX(s.vfoHz + (s.mode === "DIGL" ? -1 : 1) * pskTone.get());
            sx.strokeStyle = "#ffcc33";
            sx.setLineDash([]);
            sx.beginPath();
            sx.moveTo(x, 0);
            sx.lineTo(x, H);
            sx.stroke();
            sx.fillStyle = "#ffcc33";
            sx.font = "11px sans-serif";
            sx.fillText("PSK", x + 3, 24);
          }
          const rt = isDig && dsub !== "rtty" ? null : rttyRfOffsets(s.mode);
          if (rt) {
            // RTTY: afstemstreep midden tussen mark en space, dunne lijnen op de tonen
            sx.strokeStyle = "rgba(255,196,0,0.35)";
            sx.setLineDash([2, 4]);
            sx.beginPath();
            sx.moveTo(xv, 0);
            sx.lineTo(xv, H);
            sx.stroke();
            sx.setLineDash([3, 3]);
            for (const [off, col] of [[rt.mark, "#4fd1ff"], [rt.space, "#ff7ad9"]] as const) {
              const x = hzToX(s.vfoHz + off);
              sx.strokeStyle = col;
              sx.beginPath();
              sx.moveTo(x, 0);
              sx.lineTo(x, H);
              sx.stroke();
            }
            sx.setLineDash([]);
            const xc = hzToX(s.vfoHz + rt.center);
            sx.strokeStyle = "#ffc400";
            sx.lineWidth = 2;
            sx.beginPath();
            sx.moveTo(xc, 0);
            sx.lineTo(xc, H);
            sx.stroke();
            sx.lineWidth = 1;
          } else {
            sx.strokeStyle = "#ffc400";
            sx.beginPath();
            sx.moveTo(xv, 0);
            sx.lineTo(xv, H);
            sx.stroke();
          }
        }
        // handmatige notches: rood vlak, gestreept als uitgeschakeld
        {
          const hzToX = (hz: number) => ((hz - f.centerHz) / (f.hzPerPixel * f.width) + 0.5) * W;
          for (const n of notchesRef.current) {
            const xa = hzToX(n.centerHz - n.widthHz / 2);
            const xb = hzToX(n.centerHz + n.widthHz / 2);
            if (xb < 0 || xa > W) continue;
            const w = Math.max(2, xb - xa);
            const x0 = (xa + xb) / 2 - w / 2;
            sx.fillStyle = n.active ? "rgba(255,70,70,0.28)" : "rgba(255,70,70,0.08)";
            sx.fillRect(x0, 0, w, H);
            sx.strokeStyle = n.active ? "#ff4646" : "rgba(255,70,70,0.5)";
            sx.setLineDash(n.active ? [] : [4, 4]);
            sx.beginPath();
            sx.moveTo(x0, 0); sx.lineTo(x0, H);
            sx.moveTo(x0 + w, 0); sx.lineTo(x0 + w, H);
            sx.stroke();
            sx.setLineDash([]);
          }
        }
        const pan = resample(f.pan, W);
        sx.beginPath();
        for (let x = 0; x < W; x++) {
          const y = H - Math.max(0, Math.min(1, norm(pan[x]))) * H;
          if (x === 0) sx.moveTo(x, y);
          else sx.lineTo(x, y);
        }
        const sc2 = specColors();
        sx.strokeStyle = sc2.line;
        sx.lineWidth = Math.max(1, W / Math.max(1, sc.clientWidth));
        sx.stroke();
        if (sc2.fill !== "none") {
          sx.lineTo(W, H);
          sx.lineTo(0, H);
          sx.closePath();
          if (sc2.fill === "light") {
            sx.fillStyle = sc2.line + "1f"; // ~12 % dekking
          } else {
            // verloop in de waterval-kleuren: onderaan zwak, bovenaan de sterkste kleur
            const lut = wfLut();
            const g = sx.createLinearGradient(0, H, 0, 0);
            for (let k = 0; k <= 4; k++) {
              const i = Math.round((0.15 + 0.85 * (k / 4)) * 255) * 3;
              g.addColorStop(k / 4, `rgba(${lut[i]},${lut[i + 1]},${lut[i + 2]},${(0.25 + 0.45 * (k / 4)).toFixed(2)})`);
            }
            sx.fillStyle = g;
          }
          sx.fill();
        }
      }

      // Waterval: nieuwe regel(s) bovenaan, rest schuift omlaag
      const wc = wfRef.current;
      const wx = wc?.getContext("2d");
      if (wc && wx && f.wfValid) {
        const W = wc.width, H = wc.height;
        // verstemd of gezoomd: oude beelden niet meer meetellen
        if (!wfSum || wfSum.length !== f.wf.length || wfCenter !== f.centerHz || wfHzPx !== f.hzPerPixel) {
          wfSum = new Float32Array(f.wf.length);
          wfCount = 0;
          wfCenter = f.centerHz;
          wfHzPx = f.hzPerPixel;
        }
        for (let i = 0; i < wfSum.length; i++) wfSum[i] += f.wf[i];
        wfCount++;
        wfDue += wfSpeedRef.current;
        const rows = Math.floor(wfDue / 100);
        if (rows > 0) {
          wfDue -= rows * 100;
          if (H > rows) wx.drawImage(wc, 0, 0, W, H - rows, 0, rows, W, H - rows);
          const row = wx.createImageData(W, 1);
          const wf = resample(wfSum.map((v) => v / wfCount), W);
          const lut = wfLut();
          for (let x = 0; x < W; x++) wfPixel(row.data, x, norm(wf[x]), lut);
          for (let y = 0; y < rows; y++) wx.putImageData(row, 0, y);
          wfSum.fill(0);
          wfCount = 0;
        }
      }
    }

    return () => {
      off();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [engine]);

  const xToHz = (clientX: number, el: HTMLElement) => {
    const f = lastFrame.current;
    if (!f) return null;
    const r = el.getBoundingClientRect();
    const t = (clientX - r.left) / r.width - 0.5;
    return f.centerHz + t * f.hzPerPixel * f.width;
  };

  // ---- filterranden slepen ----
  // Na een sleepbeweging mag de klik niet ook nog afstemmen.
  const suppressClick = useRef(false);

  /** Welke filterrand ligt onder de muis (binnen een paar pixels)? */
  const edgeAt = (clientX: number, el: HTMLElement): "low" | "high" | null => {
    const f = lastFrame.current;
    const s = stateRef.current;
    if (!f || !s || s.status !== "Connected") return null;
    const r = el.getBoundingClientRect();
    const toX = (hz: number) => r.left + ((hz - f.centerHz) / (f.hzPerPixel * f.width) + 0.5) * r.width;
    const pb = passbandHz(s);
    const dl = Math.abs(clientX - toX(pb.low));
    const dh = Math.abs(clientX - toX(pb.high));
    const best = Math.min(dl, dh);
    if (best > EDGE_HIT_PX) return null;
    return dl <= dh ? "low" : "high";
  };

  /** Split: offset tussen de TX-streep en de zendfrequentie (RTTY zendt mark/space rond het midden). */
  const txOffset = (s: EngineState) => {
    const dsub = digSub.get();
    const isDig = s.mode === "DIGL" || s.mode === "DIGU";
    return (isDig && dsub !== "rtty" ? null : rttyRfOffsets(s.mode))?.center ?? 0;
  };

  /** Ligt de TX-streep (split) onder de muis? */
  const txAt = (clientX: number, el: HTMLElement): boolean => {
    const f = lastFrame.current;
    const s = stateRef.current;
    if (!f || !s || s.status !== "Connected" || !s.splitEnabled || !s.splitTxHz) return false;
    const r = el.getBoundingClientRect();
    const x = r.left + ((s.splitTxHz + txOffset(s) - f.centerHz) / (f.hzPerPixel * f.width) + 0.5) * r.width;
    return Math.abs(clientX - x) <= EDGE_HIT_PX + 2;
  };

  const onAreaPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons) return;
    const el = e.currentTarget;
    el.style.cursor = txAt(e.clientX, el) || edgeAt(e.clientX, el) ? "ew-resize" : "";
    el.title = txAt(e.clientX, el) ? T("TX (split): slepen om de zendfrequentie te verplaatsen") : "";
  };

  /** Split met de muis: de TX-streep verslepen, of Shift + slepen om split te zetten en te schuiven. */
  const dragSplit = (e: React.PointerEvent<HTMLDivElement>, area: HTMLDivElement) => {
    e.preventDefault();
    suppressClick.current = true;
    area.setPointerCapture(e.pointerId);
    const s0 = stateRef.current!;
    const off = txOffset(s0);
    const snap = (hz: number) => (off ? Math.round(hz - off) : Math.round(hz / step) * step);
    let txHz = snap(xToHz(e.clientX, area) ?? (s0.splitTxHz ?? s0.vfoHz) + off);
    if (!s0.splitEnabled) void engine.setSplit(true, txHz);
    let sent = s0.splitEnabled ? s0.splitTxHz ?? 0 : txHz;
    let timer = 0;
    const flush = () => {
      timer = 0;
      if (txHz === sent) return;
      sent = txHz;
      void engine.setSplitTx(txHz).catch(() => {});
    };
    const move = (ev: PointerEvent) => {
      const hz = xToHz(ev.clientX, area);
      if (hz == null) return;
      txHz = snap(hz);
      engine.state.set({ ...(engine.state.get() as EngineState), splitEnabled: true, splitTxHz: txHz });
      if (!timer) timer = window.setTimeout(flush, 60);
    };
    const up = (ev: PointerEvent) => {
      area.releasePointerCapture(ev.pointerId);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", up);
      if (timer) window.clearTimeout(timer);
      flush();
    };
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", up);
  };

  const onAreaPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const area = e.currentTarget;
    const sNow = stateRef.current;
    if (sNow?.status === "Connected" && (txAt(e.clientX, area) || e.shiftKey)) {
      const dsub = digSub.get();
      const isDig = sNow.mode === "DIGL" || sNow.mode === "DIGU";
      if (!(isDig && (dsub === "wspr" || dsub === "ft8" || dsub === "ft4") && !txAt(e.clientX, area))) return dragSplit(e, area);
    }
    const which = edgeAt(e.clientX, area);
    const s0 = stateRef.current;
    if (!which || !s0) return;
    e.preventDefault();
    suppressClick.current = true; // een klik op de rand stemt niet af
    area.setPointerCapture(e.pointerId);
    const pitch = s0.cwPitchHz ?? 600;
    const lo = s0.mode === "CWU" ? s0.vfoHz - pitch : s0.mode === "CWL" ? s0.vfoHz + pitch : s0.vfoHz;
    let edges: [number, number] = [s0.filterLowHz, s0.filterHighHz];
    let sent = "";
    let timer = 0;
    const flush = () => {
      timer = 0;
      const key = edges.join(",");
      if (key === sent) return;
      sent = key;
      void engine.setFilter(edges[0], edges[1]).catch(() => {});
    };
    const move = (ev: PointerEvent) => {
      const hz = xToHz(ev.clientX, area);
      if (hz == null) return;
      edges = dragFilterEdge(s0.mode, [s0.filterLowHz, s0.filterHighHz], which, Math.round(hz - lo));
      // meteen tekenen, de engine volgt
      engine.state.set({ ...(engine.state.get() as EngineState), filterLowHz: edges[0], filterHighHz: edges[1] });
      if (!timer) timer = window.setTimeout(flush, 60);
    };
    const up = (ev: PointerEvent) => {
      area.releasePointerCapture(ev.pointerId);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", up);
      if (timer) window.clearTimeout(timer);
      flush();
    };
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", up);
  };

  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const hz = xToHz(e.clientX, e.currentTarget);
    if (hz == null) return;
    const dsub = digSub.get();
    const isDig = state?.mode === "DIGL" || state?.mode === "DIGU";
    const rt = isDig && dsub !== "rtty" ? null : rttyRfOffsets(state?.mode);
    if (isDig && state && dsub === "psk" && !e.shiftKey) {
      // PSK31: binnen het audiobereik de toon kiezen, anders zo afstemmen dat het signaal op de toon valt
      const sign = state.mode === "DIGL" ? -1 : 1;
      const audio = sign * (hz - state.vfoHz);
      if (audio >= 200 && audio <= 3500) setPskTone(audio);
      else engine.setVfo(Math.round(hz - sign * pskTone.get()));
      return;
    }
    if (isDig && (dsub === "wspr" || dsub === "ft8" || dsub === "ft4") && !e.shiftKey) return; // vaste frequentie
    // RTTY: het aangeklikte signaal komt midden tussen mark en space
    if (rt) engine.setVfo(Math.round(hz - rt.center));
    else engine.setVfo(Math.round(hz / step) * step);
  };

  /** marge in Hz die overeenkomt met een paar schermpixels, voor het raken van smalle notches */
  const hitMargin = (el: HTMLElement) => {
    const f = lastFrame.current;
    if (!f) return 0;
    return (6 / el.getBoundingClientRect().width) * f.hzPerPixel * f.width;
  };

  // Rechtermuisknop: notch plaatsen, of de notch onder de muis verwijderen.
  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const hz = xToHz(e.clientX, e.currentTarget);
    if (hz == null || state?.status !== "Connected") return;
    const i = engine.notchAt(hz, hitMargin(e.currentTarget));
    if (i >= 0) engine.removeNotch(i);
    else engine.addNotch(Math.round(hz));
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || !state) return; // Ctrl+wiel = venster-zoom
    if (e.altKey) {
      // Alt+wiel boven een notch: breedte aanpassen
      const hz = xToHz(e.clientX, e.currentTarget);
      const i = hz == null ? -1 : engine.notchAt(hz, hitMargin(e.currentTarget));
      if (i >= 0) {
        const n = engine.notches.get()[i];
        const f = e.deltaY < 0 ? 1.25 : 0.8;
        engine.updateNotch(i, { widthHz: Math.round(n.widthHz * f) });
      }
      return;
    }
    const st = e.shiftKey ? step * 10 : step;
    const dir = e.deltaY < 0 ? 1 : -1;
    engine.setVfo(Math.round(state.vfoHz / st) * st + dir * st);
  };

  const zoom = state?.zoomLevel ?? 1;
  const layout = useLayout();
  const [toolsOpen, setToolsOpen] = useState(false);

  return (
    <div className={`pan ${layout === "compact" ? "pan-compact" : ""}`}>
      {overlay && <div className="pan-overlay">{overlay}</div>}
      {layout === "compact" && (
        <button className={`pan-gear ${toolsOpen ? "on" : ""}`} onClick={() => setToolsOpen(!toolsOpen)} title={T("Spectrum: zoom, vloer en top")}>
          ⚙ ×{zoom}
        </button>
      )}
      <div className={`pan-tools ${layout === "compact" ? (toolsOpen ? "pan-pop" : "pan-hidden") : ""}`}>
        <div className="pan-left">
          <div className="pan-row">
            <button onClick={() => engine.setZoom(Math.max(1, zoom - 1), state?.vfoHz)}>{T("− zoom")}</button>
            <span className="dim">×{zoom}</span>
            <button onClick={() => engine.setZoom(zoom + 1, state?.vfoHz)}>{T("+ zoom")}</button>
            {notches.length > 0 && (
              <button
                className={notches.some((n) => n.active) ? "on" : ""}
                title={T("Alle notches aan/uit (rechtsklik in het spectrum = notch plaatsen/verwijderen)")}
                onClick={() => {
                  const on = !notches.some((n) => n.active);
                  engine.setNotches(notches.map((n) => ({ ...n, active: on })));
                }}
              >
                {T("notch")}{" "}{notches.length}
              </button>
            )}
            {hasSpots && (
              <button
                className={spotsOn ? "on" : ""}
                title={T("DX-spots van BoltCluster of je logger (via TCI) in het spectrum. Klik op een spot = afstemmen.")}
                onClick={() => setSpotsEnabled(!spotsOn)}
              >
                {T("spots")}{" "}{spotsOn ? spots.length : ""}
              </button>
            )}
            <span className="spacer" />
            <button onClick={() => autoFloor(false)} title={T("Vloer net onder de gemeten ruisvloer zetten")}>
              {T("Auto")}
            </button>
            <label title={T("Vloer elke seconde bijwerken")}>
              <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
              {T("volg")}
            </label>
          </div>
          <Slider
            label={T("waterval")}
            min={WF_SPEED_MIN}
            max={WF_SPEED_MAX}
            step={10}
            reset={100}
            value={wfSpeed}
            format={(v) => `${v}%`}
            title={T("Snelheid van de waterval. Muiswiel = 10%")}
            onChange={setWfSpeed}
          />
        </div>
        <div className="pan-range">
          <Slider
            label={T("vloer")}
            min={-170}
            max={-40}
            value={range.floor}
            format={(v) => `${v}`}
            title={T("Onderkant van spectrum en waterval (dB). Muiswiel = 1 dB, Shift = 10 dB.")}
            onChange={(v) => {
              setFollow(false); // handmatig = niet meer automatisch volgen
              setRange((r) => ({ ...r, floor: Math.min(v, r.ceil - 10) }));
            }}
          />
          <Slider
            label={T("top")}
            min={-130}
            max={0}
            value={range.ceil}
            format={(v) => `${v}`}
            title={T("Bovenkant van spectrum en waterval (dB). Muiswiel = 1 dB, Shift = 10 dB.")}
            onChange={(v) => setRange((r) => ({ ...r, ceil: Math.max(v, r.floor + 10) }))}
          />
        </div>
      </div>
      <div
        ref={wrapRef}
        className="pan-area"
        onClick={onClick}
        onPointerDown={onAreaPointerDown}
        onPointerMove={onAreaPointerMove}
        onWheel={onWheel}
        onContextMenu={onContextMenu}
        title={T("Klik = afstemmen · filterrand slepen = filter breder/smaller · rechtsklik = notch plaatsen/verwijderen · Alt+wiel op notch = breedte")}
      >
        <canvas ref={specRef} className="pan-spec" style={{ flex: split }} />
        <div
          className="pan-split"
          title={T("Slepen = verdeling spectrum/waterval · dubbelklik = standaard")}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            saveSplit(SPLIT);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            const area = wrapRef.current;
            if (!area) return;
            const el = e.currentTarget;
            el.setPointerCapture(e.pointerId);
            const rect = area.getBoundingClientRect();
            const usable = rect.height - el.offsetHeight;
            let last = split;
            const move = (ev: PointerEvent) => {
              const y = Math.max(SPLIT_MIN_PX, Math.min(usable - SPLIT_MIN_PX, ev.clientY - rect.top));
              last = usable > 0 ? y / usable : SPLIT;
              setSplit(last);
            };
            const up = (ev: PointerEvent) => {
              el.releasePointerCapture(ev.pointerId);
              el.removeEventListener("pointermove", move);
              el.removeEventListener("pointerup", up);
              saveSplit(last);
            };
            el.addEventListener("pointermove", move);
            el.addEventListener("pointerup", up);
          }}
        />
        <canvas ref={wfRef} className="pan-wf" style={{ flex: 1 - split }} />
        {view && <FreqGrid centerHz={view.centerHz} spanHz={view.spanHz} widthPx={wrapRef.current?.clientWidth ?? 800} />}
      </div>
      {spotsOn && view && specBox.height > 30 && spots.length > 0 && (
        <div className="pan-spots" style={{ top: specBox.top, height: specBox.height }}>
          {layoutSpots(
            spots,
            (hz) => ((hz - view.centerHz) / view.spanHz + 0.5) * (wrapRef.current?.clientWidth ?? 0),
            Math.max(1, Math.floor((specBox.height - 20) / 17)),
          )
            .filter(({ x }) => x >= 0 && x <= (wrapRef.current?.clientWidth ?? 0))
            .map(({ sp, x, row }) => (
              <button
                key={sp.call}
                className="pan-spot"
                style={{ left: x, bottom: 2 + row * 17, color: sp.color, borderLeftColor: sp.color }}
                title={spotTitle(sp, T("{0} min geleden", Math.floor(sp.ageS / 60)))}
                onClick={(e) => {
                  e.stopPropagation();
                  clickSpot(engine, sp);
                }}
              >
                {sp.call}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

/**
 * Verticale frequentielijnen door spectrum en waterval, standaard om de 10 kHz,
 * met de frequentie in MHz bovenaan. Bij een breed beeld (lijnen te dicht op elkaar)
 * om de 20, 50 of 100 kHz.
 */
function FreqGrid({ centerHz, spanHz, widthPx }: { centerHz: number; spanHz: number; widthPx: number }) {
  if (!(spanHz > 0) || widthPx <= 0) return null;
  const steps = [10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000];
  const step = steps.find((st) => (st / spanHz) * widthPx >= 60) ?? steps[steps.length - 1];
  const lo = centerHz - spanHz / 2;
  const hi = centerHz + spanHz / 2;
  const lines: number[] = [];
  for (let hz = Math.ceil(lo / step) * step; hz <= hi && lines.length < 200; hz += step) lines.push(hz);
  return (
    <div className="pan-grid">
      {lines.map((hz) => (
        <div key={hz} className="pan-grid-line" style={{ left: `${((hz - lo) / spanHz) * 100}%` }}>
          <span>{(hz / 1e6).toFixed(hz % 100_000 ? 2 : 1)}</span>
        </div>
      ))}
    </div>
  );
}

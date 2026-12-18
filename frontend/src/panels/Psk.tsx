import { useEffect, useRef, useState } from "react";
import { specColors, wfPixel } from "../engine/specColors";
import { getDxCall } from "../engine/cw";
import { expandStation } from "../engine/station";
import { StationHint } from "./Station";
import { pskTone, setPskTone } from "../engine/digmode";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { loadPsk, loadPskMacros as loadMacros, PSK_MACRO_KEY, PSK_MODES, PskDecoder, pskMode, type PskModeId, type PskSettings, savePsk, sendPsk } from "../engine/psk";
import { stopTxAudio, txFailure, txPlaying } from "../engine/txaudio";
import { Slider } from "../ui/Slider";
import { pickCall } from "./Digital";
import { filterEdges } from "./Trx";

import { T } from "../i18n";
// PSK31 (BPSK 31,25 Bd): audiowaterval om een station te kiezen, ontvanger met
// AFC en squelch, zenden met macro's en F-toetsen. Zelfde opzet als RTTY.


const WF_LO = 200;
const WF_HI = 3000;
const FFT_N = 4096; // op 12 kHz: ~2,9 Hz per bin

/** Eenvoudige FFT (in-place, radix 2). */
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
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s;
        const vi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
      }
  }
}

export function PskPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const playing = useSignal(txPlaying);
  const tone = useSignal(pskTone);
  const connected = state?.status === "Connected";
  const [s, setS] = useState<PskSettings>(loadPsk());
  const sRef = useRef(s);
  sRef.current = s;
  const [rx, setRx] = useState("");
  const [text, setText] = useState("");
  const [macros, setMacros] = useState(loadMacros());
  const [editMacros, setEditMacros] = useState(false);
  const st = useStation();
  const [rxOn, setRxOn] = useState(true);
  const [stat, setStat] = useState({ quality: 0, hz: tone, err: 0 });
  const rxRef = useRef<HTMLDivElement>(null);
  const wfRef = useRef<HTMLCanvasElement>(null);
  const decRef = useRef<PskDecoder | null>(null);
  const buf = useRef("");

  // nieuwe toon gekozen (klik hier of in de panadapter): decoder erop zetten
  useEffect(() => {
    if (decRef.current && Math.abs(decRef.current.base - tone) > 0.5) decRef.current.setTone(tone);
  }, [tone]);

  // Ontvangen: decoder + waterval uit de audiostroom van de engine
  useEffect(() => {
    if (!rxOn) return;
    const dec = new PskDecoder(pskTone.get(), 48000, pskMode(sRef.current.mode));
    decRef.current = dec;
    dec.onChar = (c) => (buf.current += c);
    // waterval: 48 kHz → 12 kHz, FFT, één regel per ~170 ms
    const ring = new Float32Array(FFT_N);
    let ri = 0;
    let decim = 0;
    let acc = 0;
    let since = 0;
    const win = Float32Array.from({ length: FFT_N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_N));
    const drawLine = () => {
      const cv = wfRef.current;
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      const re = new Float32Array(FFT_N);
      const im = new Float32Array(FFT_N);
      for (let i = 0; i < FFT_N; i++) re[i] = ring[(ri + i) % FFT_N] * win[i];
      fft(re, im);
      const w = cv.width;
      const h = cv.height;
      ctx.drawImage(cv, 0, 0, w, h - 1, 0, 1, w, h - 1); // één regel omlaag
      const row = ctx.createImageData(w, 1);
      const binHz = 12000 / FFT_N;
      const db: number[] = [];
      for (let x = 0; x < w; x++) {
        const f = WF_LO + ((WF_HI - WF_LO) * x) / w;
        const b = Math.round(f / binHz);
        db.push(10 * Math.log10(re[b] * re[b] + im[b] * im[b] + 1e-12));
      }
      const sorted = [...db].sort((a, b) => a - b);
      const floor = sorted[Math.floor(sorted.length * 0.3)];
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
    const off = engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return; // eigen uitzending niet decoderen
      if (rate === 48000) dec.process(samples);
      const step = Math.max(1, Math.round(rate / 12000));
      for (let i = 0; i < samples.length; i++) {
        acc += samples[i];
        if (++decim < step) continue;
        ring[ri] = acc / step;
        ri = (ri + 1) % FFT_N;
        decim = 0;
        acc = 0;
        if (++since >= 2048) {
          since = 0;
          drawLine();
        }
      }
    });
    const t = window.setInterval(() => {
      dec.afc = sRef.current.afc;
      dec.squelch = sRef.current.squelch;
      const md = engine.state.get()?.mode;
      dec.reverse = md === "DIGL" || md === "LSB";
      setStat({ quality: dec.quality, hz: dec.hz, err: dec.freqErr });
      if (buf.current) {
        const add = buf.current;
        buf.current = "";
        setRx((r) => (r + add).slice(-20000));
      }
    }, 150);
    return () => {
      off();
      window.clearInterval(t);
      decRef.current = null;
    };
  }, [engine, rxOn, s.mode]);

  useEffect(() => {
    const el = rxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rx]);

  const set = (p: Partial<PskSettings>) => {
    const n = { ...s, ...p };
    setS(n);
    savePsk(n);
  };
  const expand = (t: string) => expandStation(t, st, getDxCall());

  const send = async (t: string) => {
    if (!t.trim() || !connected) return;
    const full = `\n${expand(t)} \n`;
    setRx((r) => r + `\n[TX] ${expand(t)}\n`);
    // zenden op de toon waar de decoder (met AFC) op staat
    const hz = Math.round(decRef.current?.hz ?? tone);
    const ok = await sendPsk(engine, full, hz, pskMode(s.mode), state?.mode === "DIGL" || state?.mode === "LSB");
    const why = txFailure.get();
    if (!ok && why) setRx((r) => r + `[TX mislukt: ${why}]\n`);
  };

  // Sneltoetsen: F1…F8, Esc = stop
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const n = /^F([1-8])$/.exec(e.key);
      if (n && !editMacros) {
        e.preventDefault();
        void send(macros[Number(n[1]) - 1]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        stopTxAudio();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const isDigi = state?.mode === "DIGL" || state?.mode === "DIGU" || state?.mode === "LSB" || state?.mode === "USB";
  const toneInFilter = (() => {
    if (!state) return true;
    const sign = state.mode === "DIGL" || state.mode === "LSB" ? -1 : 1;
    const lo = Math.min(state.filterLowHz, state.filterHighHz);
    const hi = Math.max(state.filterLowHz, state.filterHighHz);
    return sign * tone >= lo && sign * tone <= hi;
  })();
  const onDouble = () => {
    const w = window.getSelection()?.toString().trim().toUpperCase() ?? "";
    if (/^[A-Z0-9/]{3,}$/.test(w) && /\d/.test(w)) pickCall(w);
  };
  const xOf = (hz: number) => `${((hz - WF_LO) / (WF_HI - WF_LO)) * 100}%`;

  return (
    <div className="panel-body digital">
      <div className="row wrap">
        <span className="on-label">{T("PSK")}</span>
        <select value={s.mode} onChange={(e) => set({ mode: e.target.value as PskModeId })} title={T("PSK63 en PSK125 zijn sneller (contesten); QPSK31 heeft foutcorrectie")}>
          {PSK_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <span className="dim small">{T("klik in de waterval op een station (of in de panadapter van het TRX-venster)")}</span>
        <span className="spacer" />
        <StationHint />
      </div>

      {!isDigi && (
        <div className="row warn-row">
          <span className="warn">{T("De radio staat op")}{" "}{state?.mode ?? "?"}{T(". PSK gaat via DIGU (of DIGL).")}</span>
          <button disabled={!connected} onClick={() => engine.setMode("DIGU")}>
            {T("DIGU")}
          </button>
        </div>
      )}
      {connected && isDigi && state && !toneInFilter && (
        <div className="row warn-row">
          <span className="warn">{T("De PSK-toon (")}{tone} {T("Hz) valt buiten het filter.")}</span>
          <button onClick={() => engine.setFilter(...filterEdges(state.mode, 3000, 600, "psk"))}>{T("filter 3 kHz")}</button>
          <button onClick={() => engine.setFilter(...filterEdges(state.mode, 500, 600, "psk"))}>{T("500 Hz rond de toon")}</button>
        </div>
      )}

      <div
        className="psk-wf"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const hz = WF_LO + ((e.clientX - r.left) / r.width) * (WF_HI - WF_LO);
          setPskTone(hz);
        }}
        title={T("Klik op een PSK-signaal om het te kiezen")}
      >
        <canvas ref={wfRef} width={700} height={90} />
        <div className="psk-wf-mark" style={{ left: xOf(stat.hz) }} />
        <div className="psk-wf-scale">
          {[500, 1000, 1500, 2000, 2500].map((f) => (
            <span key={f} style={{ left: xOf(f) }}>
              {f}
            </span>
          ))}
        </div>
      </div>

      <div className="row wrap rtty-tune">
        <span className="dim">{T("toon")}</span>
        <input
          className="num"
          value={tone}
          onChange={(e) => {
            const v = Number(e.target.value.replace(/\D/g, ""));
            if (v >= 200 && v <= 3500) setPskTone(v);
          }}
        />
        <span className="dim small mono">
          {T("ontvangt op")}{" "}{stat.hz.toFixed(1)} Hz{s.afc && Math.abs(stat.hz - tone) > 0.5 ? T(" (AFC {0}{1})", stat.hz - tone > 0 ? "+" : "", (stat.hz - tone).toFixed(1)) : ""}
        </span>
        <span className="dim">{T("kwaliteit")}</span>
        <div className="lvl" title={T("Hoe zuiver het PSK-signaal is (0 = ruis)")}>
          <div style={{ width: `${Math.max(0, stat.quality) * 100}%`, background: stat.quality >= s.squelch ? undefined : "#888" }} />
        </div>
        <Slider label={T("squelch")} min={0} max={90} value={Math.round(s.squelch * 100)} reset={35} format={(v) => `${v}`}
          title={T("Alleen tekst tonen boven deze kwaliteit")} onChange={(v) => set({ squelch: v / 100 })} />
        <label className="row" title={T("De ontvanger volgt het signaal (±30 Hz rond je klik); zenden gebeurt op dezelfde toon")}>
          <input type="checkbox" checked={s.afc} onChange={(e) => set({ afc: e.target.checked })} /> {T("AFC")}
        </label>
        <label className="row">
          <input type="checkbox" checked={rxOn} onChange={(e) => setRxOn(e.target.checked)} /> {T("ontvangen")}
        </label>
        <button className="ghost" onClick={() => setRx("")}>
          {T("wis")}
        </button>
      </div>

      <div className="rtty-rx mono" ref={rxRef} onDoubleClick={onDouble} title={T("Dubbelklik op een call = in het Log-venster zetten")}>
        {rx || <span className="dim">{T("Ontvangen tekst verschijnt hier.")}</span>}
      </div>

      <div className="log-fkeys">
        {macros.map((m, i) =>
          editMacros ? (
            <label key={i} className="log-fkey-edit">
              <span className="dim">F{i + 1}</span>
              <input
                value={m}
                onChange={(e) => {
                  const n = [...macros];
                  n[i] = e.target.value;
                  setMacros(n);
                  localStorage.setItem(PSK_MACRO_KEY, JSON.stringify(n));
                }}
              />
            </label>
          ) : (
            <button key={i} disabled={!connected || !m.trim() || !!playing} onClick={() => void send(m)} title={expand(m)}>
              <span className="dim">F{i + 1}</span> {m.slice(0, 14) || T("(leeg)")}
            </button>
          ),
        )}
      </div>
      <div className="row cw-send">
        <input
          className="cw-text"
          placeholder={T("tekst om te zenden, Enter = zenden")}
          value={text}
          disabled={!connected}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              void send(text);
              setText("");
            }
          }}
        />
        <button className="primary" disabled={!connected || !text.trim() || !!playing} onClick={() => (void send(text), setText(""))}>
          {T("zend")}
        </button>
        <button className="warn" disabled={!playing} onClick={() => stopTxAudio()} title={T("Stoppen (Esc)")}>
          {T("stop")}
        </button>
        <button className="ghost" onClick={() => setEditMacros(!editMacros)}>
          {editMacros ? T("klaar") : T("macro's")}
        </button>
      </div>
      <p className="dim small">
        {T("PSK kent hoofd- en kleine letters: tekst gaat zoals je hem typt.")}{" "}{T("{MYCALL} {NAME} {QTH} {LOC}")} {T("komen uit Instellingen → Station,")}{" "}{T("{CALL}")} {T("is het tegenstation. Houd de ALC laag en de TX-EQ/CFC uit voor een schoon signaal; PSK31 is maar 60 Hz breed, PSK125 ongeveer 250 Hz.")}
      </p>
    </div>
  );
}

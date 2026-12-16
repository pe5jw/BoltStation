import { useEffect, useRef, useState } from "react";
import { getDxCall } from "../engine/cw";
import { hellTone, setHellTone } from "../engine/digmode";
import { HELL_MODES, HellDecoder, hellMode, type HellModeId, ROWS, sendHell } from "../engine/hell";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { expandStation } from "../engine/station";
import { stopTxAudio, txFailure, txPlaying } from "../engine/txaudio";
import { T } from "../i18n";
import { AudioWaterfall } from "../ui/AudioWaterfall";
import { StationHint } from "./Station";

// Hellschreiber: de ontvangen kolommen als schrijfstrook (twee keer onder
// elkaar, zodat schuin lopende tekst leesbaar blijft), zenden met macro's.

const KEY = "boltstation.hell";
const MACRO_KEY = "boltstation.hellMacros";
interface HellSettings {
  mode: HellModeId;
  reverse: boolean;
  /** zoom van de strook (pixels per punt) */
  zoom: number;
}
const DEFAULTS: HellSettings = { mode: "feld", reverse: false, zoom: 2 };
const load = (): HellSettings => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
};
const DEFAULT_MACROS = [
  "CQ CQ CQ de {MYCALL} {MYCALL} pse k",
  "{CALL} de {MYCALL} ",
  "{CALL} de {MYCALL} tnx ur rst 599 name {NAME} qth {QTH} ",
  "{CALL} de {MYCALL} tnx qso 73 sk",
  "", "", "", "",
];
const loadMacros = (): string[] => {
  try {
    const m = JSON.parse(localStorage.getItem(MACRO_KEY) ?? "null");
    return Array.isArray(m) && m.length === 8 ? m : DEFAULT_MACROS;
  } catch {
    return DEFAULT_MACROS;
  }
};

const STRIP_LINES = 4;

export function HellPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const playing = useSignal(txPlaying);
  const tone = useSignal(hellTone);
  const st = useStation();
  const connected = state?.status === "Connected";
  const [s, setS] = useState<HellSettings>(load);
  const sRef = useRef(s);
  sRef.current = s;
  const [rxOn, setRxOn] = useState(true);
  const [text, setText] = useState("");
  const [macros, setMacros] = useState(loadMacros);
  const [editMacros, setEditMacros] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const stripRef = useRef<HTMLCanvasElement>(null);
  const x = useRef(0);
  const decRef = useRef<HellDecoder | null>(null);
  const m = hellMode(s.mode);

  const set = (p: Partial<HellSettings>) => {
    const n = { ...s, ...p };
    setS(n);
    localStorage.setItem(KEY, JSON.stringify(n));
  };

  const clear = () => {
    const cv = stripRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    ctx.fillStyle = "#f5f1e6";
    ctx.fillRect(0, 0, cv.width, cv.height);
    x.current = 0;
  };

  // strook: hoogte per regel = 2 × kolom (twee kopieën onder elkaar)
  const lineH = 2 * ROWS * s.zoom + 6;
  useEffect(() => {
    const cv = stripRef.current;
    if (!cv) return;
    cv.height = lineH * STRIP_LINES;
    clear();
  }, [lineH]);

  useEffect(() => {
    if (!rxOn) return;
    const dec = new HellDecoder(m, hellTone.get());
    dec.reverse = sRef.current.reverse;
    decRef.current = dec;
    dec.onColumn = (col) => {
      const cv = stripRef.current;
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      const z = sRef.current.zoom;
      const lh = 2 * ROWS * z + 6;
      if (x.current + z > cv.width) {
        // regel vol: alles een regel omhoog (typemachine)
        ctx.drawImage(cv, 0, lh, cv.width, cv.height - lh, 0, 0, cv.width, cv.height - lh);
        ctx.fillStyle = "#f5f1e6";
        ctx.fillRect(0, cv.height - lh, cv.width, lh);
        x.current = 0;
      }
      const y0 = cv.height - lh + 3;
      for (let copy = 0; copy < 2; copy++)
        for (let r = 0; r < ROWS; r++) {
          const v = col[r];
          const g = Math.round(245 - 230 * v);
          ctx.fillStyle = `rgb(${g},${g - 4 < 0 ? 0 : g - 4},${g - 15 < 0 ? 0 : g - 15})`;
          // r = 0 is onderaan; tweede kopie erboven
          const y = y0 + (2 * ROWS - 1 - (copy * ROWS + r)) * z;
          ctx.fillRect(x.current, y, z, z);
        }
      x.current += z;
    };
    const off = engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return;
      if (rate === 48000) dec.process(samples);
    });
    return () => {
      off();
      decRef.current = null;
    };
  }, [engine, rxOn, s.mode]);

  useEffect(() => {
    if (decRef.current) decRef.current.hz = tone;
  }, [tone]);
  useEffect(() => {
    if (decRef.current) decRef.current.reverse = s.reverse;
  }, [s.reverse]);

  const expand = (t: string) => expandStation(t, st, getDxCall());
  const send = async (t: string) => {
    if (!t.trim() || !connected) return;
    setNote(null);
    const ok = await sendHell(engine, ` ${expand(t)} `, m, tone);
    const why = txFailure.get();
    if (!ok && why) setNote(T("Zenden mislukt: {0}", why));
  };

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
  const marks = m.fsk ? [tone - m.shift / 2, tone + m.shift / 2] : [];

  return (
    <div className="panel-body digital">
      <div className="row wrap">
        <span className="on-label">{T("Hell")}</span>
        <select value={s.mode} onChange={(e) => set({ mode: e.target.value as HellModeId })}>
          {HELL_MODES.map((x2) => (
            <option key={x2.id} value={x2.id}>
              {x2.name}
            </option>
          ))}
        </select>
        <span className="dim small">{T("klik in de waterval op het signaal")}</span>
        <span className="spacer" />
        <StationHint />
      </div>
      {connected && !isDigi && (
        <div className="row warn-row">
          <span className="warn">{T("De radio staat op {0}. Hell gaat via DIGU (of DIGL).", state?.mode ?? "?")}</span>
          <button onClick={() => engine.setMode("DIGU")}>{T("DIGU")}</button>
        </div>
      )}

      <AudioWaterfall tone={tone} marks={marks} onPick={setHellTone} title={T("Klik op een Hell-signaal om het te kiezen")} />

      <div className="row wrap rtty-tune">
        <span className="dim">{T("toon")}</span>
        <input
          className="num"
          value={tone}
          onChange={(e) => {
            const v = Number(e.target.value.replace(/\D/g, ""));
            if (v >= 200 && v <= 3500) setHellTone(v);
          }}
        />
        <span className="dim small">Hz</span>
        <label className="row" title={T("Zwart en wit omwisselen (FSK-modes van andere programma's)")}>
          <input type="checkbox" checked={s.reverse} onChange={(e) => set({ reverse: e.target.checked })} /> {T("omkeren")}
        </label>
        <label className="row">
          {T("zoom")}
          <select value={s.zoom} onChange={(e) => set({ zoom: Number(e.target.value) })}>
            {[1, 2, 3].map((z) => (
              <option key={z} value={z}>
                {z}×
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <input type="checkbox" checked={rxOn} onChange={(e) => setRxOn(e.target.checked)} /> {T("ontvangen")}
        </label>
        <button className="ghost" onClick={clear}>
          {T("wis")}
        </button>
      </div>

      <div className="hell-strip">
        <canvas ref={stripRef} width={900} height={lineH * STRIP_LINES} />
      </div>

      <div className="log-fkeys">
        {macros.map((mm, i) =>
          editMacros ? (
            <label key={i} className="log-fkey-edit">
              <span className="dim">F{i + 1}</span>
              <input
                value={mm}
                onChange={(e) => {
                  const n = [...macros];
                  n[i] = e.target.value;
                  setMacros(n);
                  localStorage.setItem(MACRO_KEY, JSON.stringify(n));
                }}
              />
            </label>
          ) : (
            <button key={i} disabled={!connected || !mm.trim() || !!playing} onClick={() => void send(mm)} title={expand(mm)}>
              <span className="dim">F{i + 1}</span> {mm.slice(0, 14) || T("(leeg)")}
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
      {note && <div className="error">{note}</div>}
      <p className="dim small">
        {T("Hell wordt met het oog gelezen: de tekst staat twee keer onder elkaar, zodat hij ook leesbaar is als hij schuin loopt. Kleine letters worden hoofdletters. {MYCALL} {NAME} {QTH} {LOC} komen uit Instellingen → Station, {CALL} is het tegenstation.")}
      </p>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { getDxCall, getOperator } from "../engine/cw";
import { afcOn, RttyAfc, rttyAfcStep, setAfc } from "../engine/afc";
import { useEngine, useSignal } from "../engine/hooks";
import { filterEdges } from "./Trx";
import { loadRtty, loadRttyMacros, RTTY_MACRO_KEY, RttyDecoder, type RttySettings, saveRtty, sendRtty, tones } from "../engine/rtty";
import { stopTxAudio, txFailure, txPlaying } from "../engine/txaudio";
import { Slider } from "../ui/Slider";
import { WsprPanel } from "./Wspr";
import { PskPanel } from "./Psk";
import { digSub, type DigSub, setDigSub } from "../engine/digmode";

// Digitaal: RTTY ontvangen en zenden (PSK31 en WSPR in eigen bestanden).
// Dubbelklik op een woord in de ontvangen tekst zet het als call in het Log-venster.

const MACRO_KEY = RTTY_MACRO_KEY;
const loadMacros = loadRttyMacros;

/** Call doorgeven aan het Log-venster (via gedeelde opslag; het Log-venster luistert mee). */
export function pickCall(call: string) {
  // ook in dit venster zelf (storage-events komen alleen in andere vensters aan)
  window.dispatchEvent(new CustomEvent("boltstation-pick-call", { detail: call }));
  try {
    localStorage.setItem("boltstation.pickCall", JSON.stringify({ call, t: Date.now() }));
  } catch {
    /* niet erg */
  }
}

function RttyPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const playing = useSignal(txPlaying);
  const connected = state?.status === "Connected";
  const [s, setS] = useState<RttySettings>(loadRtty());
  const sRef = useRef(s);
  sRef.current = s;
  const modeRef = useRef(state?.mode);
  modeRef.current = state?.mode;
  const [rx, setRx] = useState("");
  const [level, setLevel] = useState({ mark: 0, space: 0, quality: 0 });
  const [text, setText] = useState("");
  const [macros, setMacros] = useState(loadMacros());
  const [editMacros, setEditMacros] = useState(false);
  const [mycall, setMycall] = useState("");
  const [rxOn, setRxOn] = useState(true);
  const rxRef = useRef<HTMLDivElement>(null);
  const afcRef = useRef(new RttyAfc());
  const afc = useSignal(afcOn);
  const [afcOff, setAfcOff] = useState<number | null>(null);
  const buf = useRef("");

  useEffect(() => {
    getOperator(engine)
      .then((o) => setMycall(o.callsign))
      .catch(() => {});
  }, [engine]);

  // Ontvangen: audiostroom van de engine naar de decoder
  useEffect(() => {
    if (!rxOn) return;
    const dec = new RttyDecoder(
      () => sRef.current,
      () => modeRef.current,
      (c) => (buf.current += c),
    );
    const afcEst = afcRef.current;
    const off = engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return; // eigen uitzending niet decoderen
      dec.push(samples, rate);
      afcEst.push(samples, rate);
    });
    let tick = 0;
    const t = window.setInterval(() => {
      setLevel({ ...dec.level });
      if (++tick % 5 === 0 && !txPlaying.get()) {
        rttyAfcStep(engine, afcEst, sRef.current);
        setAfcOff(afcEst.lastOffset);
      }
      if (buf.current) {
        const add = buf.current;
        buf.current = "";
        setRx((r) => (r + add).slice(-20000));
      }
    }, 100);
    return () => {
      off();
      window.clearInterval(t);
    };
  }, [engine, rxOn]);

  useEffect(() => {
    const el = rxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rx]);

  const set = (p: Partial<RttySettings>) => {
    const n = { ...s, ...p };
    setS(n);
    saveRtty(n);
  };

  const expand = (t: string) =>
    t
      .replace(/\{MYCALL\}/gi, mycall)
      .replace(/\{CALL\}/gi, getDxCall());

  const send = async (t: string) => {
    if (!t.trim() || !connected) return;
    const full = `\n${expand(t).toUpperCase()} \n`;
    setRx((r) => r + `\n[TX] ${expand(t).toUpperCase()}\n`);
    const ok = await sendRtty(engine, full, s);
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

  const t = tones(s, state?.mode);
  // Audio-offsets van de tonen vergeleken met het filter (DIGL: negatieve kant)
  const tonesInFilter = (() => {
    if (!state) return true;
    const sign = state.mode === "DIGL" || state.mode === "LSB" ? -1 : 1;
    const lo = Math.min(state.filterLowHz, state.filterHighHz);
    const hi = Math.max(state.filterLowHz, state.filterHighHz);
    return [t.mark, t.space].every((f) => sign * f >= lo && sign * f <= hi);
  })();
  const isDigi = state?.mode === "DIGL" || state?.mode === "DIGU" || state?.mode === "LSB" || state?.mode === "USB";
  const max = Math.max(level.mark, level.space, 1e-6);

  const onDouble = () => {
    const w = window.getSelection()?.toString().trim().toUpperCase() ?? "";
    if (/^[A-Z0-9/]{3,}$/.test(w) && /\d/.test(w)) pickCall(w);
  };

  return (
    <div className="panel-body digital">
      <div className="row wrap">
        <span className="on-label">RTTY</span>
        <span className="dim small">FT8/FT4: WSJT-X via Koppelingen (CAT of TCI)</span>
      </div>

      {!isDigi && (
        <div className="row warn-row">
          <span className="warn">De radio staat op {state?.mode ?? "?"}. RTTY gaat via DIGL (of LSB).</span>
          <button disabled={!connected} onClick={() => engine.setMode("DIGL")}>
            DIGL
          </button>
        </div>
      )}

      {connected && isDigi && state && !tonesInFilter && (
        <div className="row warn-row">
          <span className="warn">De RTTY-tonen ({t.mark}/{t.space} Hz) vallen buiten het filter.</span>
          <button onClick={() => engine.setFilter(...filterEdges(state.mode, 500, 600, "rtty"))}>filter 500 Hz op RTTY</button>
        </div>
      )}

      <div className="row wrap rtty-settings">
        <label className="row">
          <span className="dim">toon</span>
          <input className="num" value={s.lowHz} onChange={(e) => set({ lowHz: Number(e.target.value.replace(/\D/g, "")) || 2125 })} />
          <span className="dim">Hz</span>
        </label>
        <label className="row">
          <span className="dim">shift</span>
          <select value={s.shiftHz} onChange={(e) => set({ shiftHz: Number(e.target.value) })}>
            {[170, 200, 425, 850].map((v) => (
              <option key={v} value={v}>
                {v} Hz
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <span className="dim">baud</span>
          <select value={s.baud} onChange={(e) => set({ baud: Number(e.target.value) })}>
            {[45.45, 50, 75, 100].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="row" title="Mark en space omdraaien (als de tekst onleesbaar is maar wel 'klinkt' als RTTY)">
          <input type="checkbox" checked={s.reverse} onChange={(e) => set({ reverse: e.target.checked })} />
          omdraaien
        </label>
        <span className="dim small mono">
          mark {t.mark} · space {t.space}
        </span>
      </div>

      <div className="row rtty-tune" title="Afstemmen: beide balken ongeveer even hoog en zo hoog mogelijk tijdens een signaal">
        <span className="dim">mark</span>
        <div className="lvl">
          <div style={{ width: `${(level.mark / max) * 100}%` }} />
        </div>
        <span className="dim">space</span>
        <div className="lvl">
          <div style={{ width: `${(level.space / max) * 100}%` }} />
        </div>
        <Slider label="squelch" min={0} max={80} value={Math.round(s.squelch * 100)} reset={25} format={(v) => `${v}`}
          title="Hoger = minder rommel bij ruis, maar zwakke signalen vallen weg" onChange={(v) => set({ squelch: v / 100 })} />
        <label className="row">
          <input type="checkbox" checked={rxOn} onChange={(e) => setRxOn(e.target.checked)} />
          ontvangen
        </label>
        <label className="row" title="AFC: de VFO volgt het RTTY-signaal binnen de filterbandbreedte, zodat je ook precies op zijn frequentie zendt">
          <input type="checkbox" checked={afc} onChange={(e) => setAfc(e.target.checked)} />
          AFC
        </label>
        <button
          className="ghost"
          disabled={!connected}
          onClick={() => {
            const d = rttyAfcStep(engine, afcRef.current, s, true);
            if (d == null) setAfcOff(null);
          }}
          title="Eenmalig nuldraaien op het RTTY-signaal in het filter"
        >
          nuldraaien
        </button>
        <span className="dim small mono">{afcOff != null ? `${afcOff > 0 ? "+" : ""}${afcOff} Hz` : ""}</span>
        <button className="ghost" onClick={() => setRx("")}>
          wis
        </button>
      </div>

      <div className="rtty-rx mono" ref={rxRef} onDoubleClick={onDouble} title="Dubbelklik op een call = in het Log-venster zetten">
        {rx || <span className="dim">Ontvangen tekst verschijnt hier.</span>}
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
                  localStorage.setItem(MACRO_KEY, JSON.stringify(n));
                }}
              />
            </label>
          ) : (
            <button key={i} disabled={!connected || !m.trim() || !!playing} onClick={() => void send(m)} title={expand(m)}>
              <span className="dim">F{i + 1}</span> {m.slice(0, 14) || "(leeg)"}
            </button>
          ),
        )}
      </div>
      <div className="row cw-send">
        <input
          className="cw-text"
          placeholder="tekst om te zenden, Enter = zenden"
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
          zend
        </button>
        <button className="warn" disabled={!playing} onClick={() => stopTxAudio()} title="Stoppen (Esc)">
          stop
        </button>
        <button className="ghost" onClick={() => setEditMacros(!editMacros)}>
          {editMacros ? "klaar" : "macro's"}
        </button>
      </div>
      <p className="dim small">
        {"{MYCALL}"} en {"{CALL}"} worden ingevuld (call van het tegenstation uit Log/CW). Zet de TX-EQ en CFC uit tijdens RTTY voor een schoon
        signaal, en houd de ALC laag.
      </p>
    </div>
  );
}

/** Kleine RTTY-ontvanger voor het Log-venster: tekst, mark/space, AFC; dubbelklik = call overnemen. */
export function RttyMini() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const afc = useSignal(afcOn);
  const modeRef = useRef(state?.mode);
  modeRef.current = state?.mode;
  const [rx, setRx] = useState("");
  const [level, setLevel] = useState({ mark: 0, space: 0, quality: 0 });
  const [afcOff, setAfcOff] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let settings = loadRtty();
    const refresh = window.setInterval(() => (settings = loadRtty()), 1000);
    let buf = "";
    const dec = new RttyDecoder(
      () => settings,
      () => modeRef.current,
      (c) => (buf += c),
    );
    const est = new RttyAfc();
    const off = engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return;
      dec.push(samples, rate);
      est.push(samples, rate);
    });
    let tick = 0;
    const t = window.setInterval(() => {
      setLevel({ ...dec.level });
      if (++tick % 5 === 0 && !txPlaying.get()) {
        rttyAfcStep(engine, est, settings);
        setAfcOff(est.lastOffset);
      }
      if (buf) {
        const add = buf;
        buf = "";
        setRx((r) => (r + add).slice(-6000));
      }
    }, 100);
    return () => {
      off();
      window.clearInterval(t);
      window.clearInterval(refresh);
    };
  }, [engine]);

  useEffect(() => {
    const el = boxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rx]);

  const max = Math.max(level.mark, level.space, 1e-6);
  const onDouble = () => {
    const w = window.getSelection()?.toString().trim().toUpperCase() ?? "";
    if (/^[A-Z0-9/]{3,}$/.test(w) && /\d/.test(w)) pickCall(w);
  };

  return (
    <div className="cwdec compact rtty-mini">
      <div className="row wrap cwdec-head rtty-tune">
        <span className="dim small">RTTY</span>
        <span className="dim small">mark</span>
        <div className="lvl">
          <div style={{ width: `${(level.mark / max) * 100}%` }} />
        </div>
        <span className="dim small">space</span>
        <div className="lvl">
          <div style={{ width: `${(level.space / max) * 100}%` }} />
        </div>
        <label className="row" title="AFC: de VFO volgt het RTTY-signaal binnen het filter">
          <input type="checkbox" checked={afc} onChange={(e) => setAfc(e.target.checked)} />
          AFC
        </label>
        <span className="dim small mono">{afcOff != null ? `${afcOff > 0 ? "+" : ""}${afcOff} Hz` : ""}</span>
        <button className="ghost" onClick={() => setRx("")}>
          wis
        </button>
      </div>
      <div className="cwdec-text mono" ref={boxRef} onDoubleClick={onDouble} title="Dubbelklik op een call = in het call-veld">
        {rx || <span className="dim">Ontvangen RTTY verschijnt hier.</span>}
      </div>
    </div>
  );
}

/** Digitaal-venster: RTTY, PSK31 en WSPR als tabbladen; volgt de keuze onder DIGL/DIGU. */
export function DigitalPanel() {
  const sub = useSignal(digSub);
  const tab = sub === "psk" || sub === "wspr" ? sub : sub === "rtty" ? "rtty" : "ft";
  const tabs: { id: DigSub; label: string }[] = [
    { id: "rtty", label: "RTTY" },
    { id: "psk", label: "PSK31" },
    { id: "wspr", label: "WSPR" },
  ];
  return (
    <>
      <div className="row dig-tabs">
        {tabs.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : "ghost"} onClick={() => setDigSub(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "rtty" ? (
        <RttyPanel />
      ) : tab === "psk" ? (
        <PskPanel />
      ) : tab === "wspr" ? (
        <WsprPanel />
      ) : (
        <div className="panel-body digital">
          <p>
            <b>{sub.toUpperCase()}</b> loopt via WSJT-X. BoltStation heeft de radio op DIGU, de {sub.toUpperCase()}-frequentie en filter 3 kHz
            gezet. Koppel WSJT-X via Instellingen → Koppelingen (CAT of TCI); gelogde QSO's komen vanzelf in het log.
          </p>
        </div>
      )}
    </>
  );
}

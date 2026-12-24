import { type ReactNode, useEffect, useRef, useState } from "react";
import { useStoredMacros } from "../engine/macros";
import { openMacroSettings } from "./Macros";
import { SmartRttyDecoder } from "../engine/rttysmart";
import { XyScope } from "../ui/XyScope";
import { DeepRttyDecoder, deepRttySupported } from "../engine/deeprtty/receiver";
import { useLowPower } from "../engine/lowpower";
import { getDxCall } from "../engine/cw";
import { expandStation } from "../engine/station";
import { StationHint } from "./Station";
import { afcOn, RttyAfc, rttyAfcStep, setAfc } from "../engine/afc";
import { wideAnalysis } from "../engine/analyse";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { filterEdges } from "./Trx";
import { loadRtty, loadRttyMacros, RTTY_MACRO_KEY, RttyDecoder, type RttySettings, saveRtty, sendRtty, tones } from "../engine/rtty";
import { stopTxAudio, txFailure, txPlaying } from "../engine/txaudio";
import { Slider } from "../ui/Slider";
import { WsprPanel } from "./Wspr";
import { PskPanel } from "./Psk";
import { HellPanel } from "./Hell";
import { SstvPanel } from "./Sstv";
import { digSub, type DigSub, selectDigSub, setDigSub } from "../engine/digmode";
import { CwPanel } from "./Cw";
import { FtPanel } from "./Ft";
import { AnalysePanel } from "./Analyse";

import { T } from "../i18n";
const LAST_TAB_KEY = "boltstation.decoderTab";

// Decoder-venster (Analyse, CW, RTTY, PSK31, WSPR, FT8/FT4). Hier: RTTY ontvangen en zenden (PSK31 en WSPR in eigen bestanden).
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

/** Marker voor een twijfelachtig teken (slimme decoder); wordt grijs getoond. */
const WEAK = "\u0001";
const WEAK_CONF = 0.35;
/** Tekst met WEAK-markers → spans (twijfel grijs). */
function renderWeak(t: string) {
  if (!t.includes(WEAK)) return t;
  const out: ReactNode[] = [];
  let plain = "";
  for (let i = 0; i < t.length; i += 1) {
    if (t[i] === WEAK && i + 1 < t.length) {
      if (plain) out.push(plain);
      plain = "";
      out.push(
        <span key={i} className="weak">
          {t[i + 1]}
        </span>,
      );
      i += 1;
    } else plain += t[i];
  }
  if (plain) out.push(plain);
  return out;
}

type RttyKind = "klassiek" | "slim" | "diep";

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
  const macros = useStoredMacros(MACRO_KEY, loadMacros);
  const st = useStation();
  const [rxOn, setRxOn] = useState(true);
  const rxRef = useRef<HTMLDivElement>(null);
  const afcRef = useRef(new RttyAfc());
  const afc = useSignal(afcOn);
  const [afcOff, setAfcOff] = useState<number | null>(null);
  const buf = useRef("");

  // klassiek = UART op flanken; slim = hele tekens, energie per bit, ritme (rttysmart.ts);
  // diep = DeepRTTY (neuraal netwerk, alleen 45,45 Bd / 170 Hz; anders klassiek)
  const [kind, setKind] = useState<RttyKind>(() => {
    const k = localStorage.getItem("boltstation.rttyDecKind");
    return k === "slim" || k === "diep" ? k : "klassiek";
  });
  const [deepState, setDeepState] = useState<{ ready: boolean; error?: string }>({ ready: false });
  const deepOk = deepRttySupported(s);
  const active: RttyKind = kind === "diep" && !deepOk ? "klassiek" : kind;
  const saving = useLowPower();
  const chooseKind = (k: RttyKind) => {
    setKind(k);
    try {
      localStorage.setItem("boltstation.rttyDecKind", k);
    } catch {
      /* niet erg */
    }
  };

  // Ontvangen: audiostroom van de engine naar de decoder
  useEffect(() => {
    if (!rxOn) return;
    if (active === "diep") setDeepState({ ready: false });
    const deep =
      active === "diep"
        ? new DeepRttyDecoder(
            () => sRef.current,
            () => modeRef.current,
            (c) => (buf.current += c.conf < WEAK_CONF ? WEAK + c.ch : c.ch),
            setDeepState,
          )
        : null;
    const dec =
      deep ??
      (active === "slim"
        ? new SmartRttyDecoder(
            () => sRef.current,
            () => modeRef.current,
            // twijfelachtige tekens gemarkeerd (WEAK ervoor), grijs getoond
            (c) => (buf.current += c.conf < WEAK_CONF ? WEAK + c.ch : c.ch),
          )
        : new RttyDecoder(
            () => sRef.current,
            () => modeRef.current,
            (c) => (buf.current += c),
          ));
    const afcEst = afcRef.current;
    const off = engine.onRxAudio((samples, rate) => {
      if (txPlaying.get()) return; // eigen uitzending niet decoderen
      dec.push(samples, rate);
      afcEst.push(samples, rate);
    });
    let tick = 0;
    let shared = "";
    const t = window.setInterval(() => {
      setLevel({ ...dec.level });
      if (++tick % 5 === 0 && !txPlaying.get()) {
        rttyAfcStep(engine, afcEst, sRef.current);
        setAfcOff(afcEst.lastOffset);
      }
      if (buf.current) {
        const add = buf.current;
        buf.current = "";
        shared += add;
        setRx((r) => (r + add).slice(-20000));
      }
      // naar het Log-venster (RTTY-regel), zodat dat niet zelf hoeft te decoderen
      if (tick % 2 === 0) {
        shareRtty({ text: shared.split(WEAK).join(""), level: { ...dec.level }, afcOff: afcEst.lastOffset });
        shared = "";
      }
    }, 100);
    return () => {
      off();
      window.clearInterval(t);
      deep?.stop();
    };
  }, [active, engine, rxOn, saving]);

  useEffect(() => {
    const el = rxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rx]);

  const set = (p: Partial<RttySettings>) => {
    const n = { ...s, ...p };
    setS(n);
    saveRtty(n);
  };

  const expand = (t: string) => expandStation(t, st, getDxCall());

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
      if (n) {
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
        <span className="on-label">{T("RTTY")}</span>
        <span className="dim small">{T("FT8/FT4: WSJT-X via Koppelingen (CAT of TCI)")}</span>
        <span className="spacer" />
        <StationHint />
      </div>

      {!isDigi && (
        <div className="row warn-row">
          <span className="warn">{T("De radio staat op")}{" "}{state?.mode ?? "?"}{T(". RTTY gaat via DIGL (of LSB).")}</span>
          <button disabled={!connected} onClick={() => engine.setMode("DIGL")}>
            {T("DIGL")}
          </button>
        </div>
      )}

      {connected && isDigi && state && !tonesInFilter && (
        <div className="row warn-row">
          <span className="warn">{T("De RTTY-tonen (")}{t.mark}/{t.space} {T("Hz) vallen buiten het filter.")}</span>
          <button onClick={() => engine.setFilter(...filterEdges(state.mode, 500, 600, "rtty"))}>{T("filter 500 Hz op RTTY")}</button>
        </div>
      )}

      <div className="row wrap rtty-settings">
        <label className="row">
          <span className="dim">{T("toon")}</span>
          <input className="num" value={s.lowHz} onChange={(e) => set({ lowHz: Number(e.target.value.replace(/\D/g, "")) || 2125 })} />
          <span className="dim">Hz</span>
        </label>
        <label className="row">
          <span className="dim">{T("shift")}</span>
          <select value={s.shiftHz} onChange={(e) => set({ shiftHz: Number(e.target.value) })}>
            {[170, 200, 425, 850].map((v) => (
              <option key={v} value={v}>
                {v} Hz
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <span className="dim">{T("baud")}</span>
          <select value={s.baud} onChange={(e) => set({ baud: Number(e.target.value) })}>
            {[45.45, 50, 75, 100].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="row" title={T("Mark en space omdraaien (als de tekst onleesbaar is maar wel 'klinkt' als RTTY)")}>
          <input type="checkbox" checked={s.reverse} onChange={(e) => set({ reverse: e.target.checked })} />
          {T("omdraaien")}
        </label>
        <label
          className="row"
          title={T("Engine: de engine maakt de RTTY zelf (exacte timing, ook voor TCI-programma's en als dit venster dicht is). Audio: BoltStation maakt de tonen en stuurt ze als TX-audio.")}
        >
          <span className="dim">{T("zenden via")}</span>
          <select value={s.via ?? "engine"} onChange={(e) => set({ via: e.target.value as RttySettings["via"] })}>
            <option value="engine">{T("engine")}</option>
            <option value="audio">{T("audio")}</option>
          </select>
        </label>
        <span className="dim small mono">
          {T("mark")}{" "}{t.mark} {T("· space")}{" "}{t.space}
        </span>
      </div>

      <div className="row rtty-tune" title={T("Afstemmen: beide balken ongeveer even hoog en zo hoog mogelijk tijdens een signaal")}>
        <span className="dim">{T("mark")}</span>
        <div className="lvl">
          <div style={{ width: `${(level.mark / max) * 100}%` }} />
        </div>
        <span className="dim">{T("space")}</span>
        <div className="lvl">
          <div style={{ width: `${(level.space / max) * 100}%` }} />
        </div>
        <Slider label={T("squelch")} min={0} max={80} value={Math.round(s.squelch * 100)} reset={12} format={(v) => `${v}`}
          title={T("Hoger = minder rommel bij ruis, maar zwakke signalen vallen weg")} onChange={(v) => set({ squelch: v / 100 })} />
        <label className="row">
          <input type="checkbox" checked={rxOn} onChange={(e) => setRxOn(e.target.checked)} />
          {T("ontvangen")}
        </label>
        <select
          value={kind}
          onChange={(e) => chooseKind(e.target.value as RttyKind)}
          title={T("Klassiek: start op elke flank. Slim: zoekt hele tekens, meet de energie over elk bit, houdt het ritme vast en corrigeert selectieve fading; twijfelachtige tekens grijs. Diep: DeepRTTY, een neuraal netwerk; veel beter bij zwakke en fadende signalen, alleen 45,45 Bd en 170 Hz shift, tekst ongeveer 1,5 s later, kost meer CPU.")}
        >
          <option value="klassiek">{T("klassiek")}</option>
          <option value="slim">{T("slim")}</option>
          <option value="diep">{T("diep")}</option>
        </select>
        {kind === "diep" && !deepOk && (
          <span className="warn small">{T("diep kan alleen 45,45 Bd en 170 Hz shift; nu klassiek")}</span>
        )}
        {active === "diep" && !deepState.ready && (
          <span className={deepState.error ? "warn small" : "dim small"} title={deepState.error}>
            {deepState.error ? `${T("DeepRTTY werkt niet")}: ${deepState.error.slice(0, 80)}` : T("model laden…")}
          </span>
        )}
        <label className="row" title={T("AFC: de VFO volgt het RTTY-signaal binnen de filterbandbreedte, zodat je ook precies op zijn frequentie zendt")}>
          <input type="checkbox" checked={afc} onChange={(e) => setAfc(e.target.checked)} />
          {T("AFC")}
        </label>
        <button
          className="ghost"
          disabled={!connected}
          onClick={() => {
            const d = rttyAfcStep(engine, afcRef.current, s, true);
            if (d == null) setAfcOff(null);
          }}
          title={T("Eenmalig nuldraaien op het RTTY-signaal in het filter")}
        >
          {T("nuldraaien")}
        </button>
        <span className="dim small mono">{afcOff != null ? T("{0}{1} Hz", afcOff > 0 ? "+" : "", afcOff) : ""}</span>
        <button className="ghost" onClick={() => setRx("")}>
          {T("wis")}
        </button>
      </div>

      <div className="rx-with-scope">
        <div className="rtty-rx mono" ref={rxRef} onDoubleClick={onDouble} title={T("Dubbelklik op een call = in het Log-venster zetten")}>
          {rx ? renderWeak(rx) : <span className="dim">{T("Ontvangen tekst verschijnt hier.")}</span>}
        </div>
        <XyScope
          kind="fsk"
          tones={() => {
            const tt = tones(sRef.current, modeRef.current);
            return [tt.mark, tt.space];
          }}
          bandwidth={() => Math.max(40, sRef.current.baud * 1.5)}
        />
      </div>

      <div className="log-fkeys">
        {macros.map((m, i) => (
            <button key={i} disabled={!connected || !m.trim() || !!playing} onClick={() => void send(m)} title={expand(m)}>
              <span className="dim">F{i + 1}</span> {m.slice(0, 14) || T("(leeg)")}
            </button>
        ))}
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
        <button className="ghost" onClick={() => openMacroSettings("rtty")} title={T("Macro's beheren in Instellingen → Macro's")}>
          {T("macro's")}
        </button>
      </div>
      <p className="dim small">
        {T("{MYCALL} {NAME} {QTH} {LOC}")} {T("komen uit Instellingen → Station,")}{" "}{T("{CALL}")} {T("is het tegenstation (uit Log/CW). Zet de TX-EQ en CFC uit tijdens RTTY voor een schoon signaal, en houd de ALC laag.")}
      </p>
    </div>
  );
}

/** Kleine RTTY-ontvanger voor het Log-venster: tekst, mark/space, AFC; dubbelklik = call overnemen. */
// RTTY delen tussen vensters: het Decoder-venster stuurt zijn tekst, niveaus en
// AFC-stand ~5× per seconde rond; het Log-venster toont die zolang ze binnenkomen
// en decodeert alleen zelf als de Decoder dicht is (anders twee decoders, twee
// audiostromen en twee AFC's tegelijk).
interface RttyShare {
  text: string;
  level: { mark: number; space: number; quality: number };
  afcOff: number | null;
}
const RTTY_SHARE_EVENT = "boltstation-rtty";
function shareRtty(m: RttyShare) {
  if (!("__TAURI_INTERNALS__" in window)) return;
  void import("@tauri-apps/api/event").then(({ emit }) => emit(RTTY_SHARE_EVENT, m)).catch(() => {});
}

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
  // tekst van het Decoder-venster binnen de laatste 1,5 s = dat decodeert al
  const [relay, setRelay] = useState(false);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let last = 0;
    let off: (() => void) | null = null;
    let dead = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<RttyShare>(RTTY_SHARE_EVENT, (e) => {
        last = Date.now();
        setRelay(true);
        const m = e.payload;
        setLevel(m.level);
        setAfcOff(m.afcOff);
        if (m.text) setRx((r) => (r + m.text).slice(-6000));
      }).then((u) => (dead ? u() : (off = u))),
    );
    const t = window.setInterval(() => setRelay(Date.now() - last < 1500), 500);
    return () => {
      dead = true;
      off?.();
      window.clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (relay) return; // het Decoder-venster decodeert al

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
  }, [engine, relay]);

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
        <span className="dim small">{T("RTTY")}</span>
        <span className="dim small">{T("mark")}</span>
        <div className="lvl">
          <div style={{ width: `${(level.mark / max) * 100}%` }} />
        </div>
        <span className="dim small">{T("space")}</span>
        <div className="lvl">
          <div style={{ width: `${(level.space / max) * 100}%` }} />
        </div>
        <label className="row" title={T("AFC: de VFO volgt het RTTY-signaal binnen het filter")}>
          <input type="checkbox" checked={afc} onChange={(e) => setAfc(e.target.checked)} />
          {T("AFC")}
        </label>
        <span className="dim small mono">{afcOff != null ? T("{0}{1} Hz", afcOff > 0 ? "+" : "", afcOff) : ""}</span>
        <button className="ghost" onClick={() => setRx("")}>
          {T("wis")}
        </button>
      </div>
      <div className="cwdec-text mono" ref={boxRef} onDoubleClick={onDouble} title={T("Dubbelklik op een call = in het call-veld")}>
        {rx || <span className="dim">{T("Ontvangen RTTY verschijnt hier.")}</span>}
      </div>
    </div>
  );
}

/**
 * Decoder-venster: CW, RTTY, PSK31 en WSPR als tabbladen. Het tabblad volgt de
 * radio (CWU/CWL → CW, DIGL/DIGU → de gekozen digimode); een tabblad kiezen zet
 * de radio in die mode.
 */
export function DigitalPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const sub = useSignal(digSub);
  const isCw = state?.mode === "CWU" || state?.mode === "CWL";
  const isDig = state?.mode === "DIGU" || state?.mode === "DIGL";
  const connected = state?.status === "Connected";
  const isVoice = connected && !isCw && !isDig && !!state && state.mode !== "FreeDv";
  const digTab = sub === "psk" || sub === "wspr" || sub === "hell" || sub === "sstv" ? sub : sub === "rtty" ? "rtty" : "ft";
  // zonder radio: het laatst gekozen tabblad
  const [last, setLast] = useState<"cw" | "dig" | "ana">(() => {
    const v = localStorage.getItem(LAST_TAB_KEY);
    return v === "cw" || v === "ana" ? v : "dig";
  });
  const remember = (v: "cw" | "dig" | "ana") => {
    setLast(v);
    localStorage.setItem(LAST_TAB_KEY, v);
  };
  const wideOn = useSignal(wideAnalysis);
  const tab = wideOn ? "ana" : isCw ? "cw" : isDig ? digTab : isVoice ? "ana" : last === "cw" ? "cw" : last === "ana" ? "ana" : digTab;
  useEffect(() => {
    if (!state || !connected) return;
    const cur = isCw ? "cw" : isDig ? "dig" : isVoice ? "ana" : null;
    if (cur && cur !== last) remember(cur);
  }, [isCw, isDig, isVoice, connected, last, state]);

  const choose = async (t: "cw" | "ana" | DigSub) => {
    if (t === "ana") {
      remember("ana");
      // analyse hoort bij spraak: vanuit CW/DIG naar de zijband aan dezelfde kant
      if (connected && state && (isCw || isDig)) await engine.setMode(state.mode === "CWL" || state.mode === "DIGL" ? "LSB" : "USB");
      return;
    }
    remember(t === "cw" ? "cw" : "dig");
    if (t === "cw") {
      if (connected && !isCw) await engine.setMode("CWU");
      return;
    }
    if (connected && !isDig) await selectDigSub(engine, t === "rtty" ? "DIGL" : "DIGU", t);
    else setDigSub(t);
  };
  const tabs: { id: "cw" | "ana" | DigSub; label: string }[] = [
    { id: "ana", label: T("Analyse") },
    { id: "cw", label: T("CW") },
    { id: "rtty", label: T("RTTY") },
    { id: "psk", label: T("PSK") },
    { id: "hell", label: T("Hell") },
    { id: "sstv", label: T("SSTV") },
    { id: "wspr", label: T("WSPR") },
    { id: "ft8", label: T("FT8/FT4") },
  ];
  return (
    <>
      <div className="row dig-tabs">
        {tabs.map((t) => (
          <button key={t.id} className={tab === t.id || (t.id === "ft8" && tab === "ft") ? "on" : "ghost"} onClick={() => void choose(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "ana" ? (
        <AnalysePanel />
      ) : tab === "cw" ? (
        <CwPanel />
      ) : tab === "rtty" ? (
        <RttyPanel />
      ) : tab === "psk" ? (
        <PskPanel />
      ) : tab === "hell" ? (
        <HellPanel />
      ) : tab === "sstv" ? (
        <SstvPanel />
      ) : tab === "wspr" ? (
        <WsprPanel />
      ) : (
        <FtPanel />
      )}
    </>
  );
}

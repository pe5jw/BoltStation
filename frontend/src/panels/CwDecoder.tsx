import { useEffect, useRef, useState } from "react";
import { afcOn, cwAfcStep, setAfc } from "../engine/afc";
import { useEngine, useSignal } from "../engine/hooks";
import type { CwDecoded } from "../engine/wire";
import { pickCall } from "./Digital";
import type { DeepCwReceiver } from "../engine/deepcw/receiver";

import { T } from "../i18n";
// CW-decoder: de klassieke decoder van de engine, of DeepCW (neuraal netwerk van
// e04, MIT, draait in BoltStation zelf). Werkt als de radio op CWU/CWL staat.
// Dubbelklik op een call = in het Log-venster (en als tegenstation in het CW-venster).

const LOCK_KEY = "boltstation.cwDecLock";
const KIND_KEY = "boltstation.cwDecKind";
type Kind = "klassiek" | "deepcw";

export function CwDecoderView({ compact = false }: { compact?: boolean }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const isCw = state?.mode === "CWU" || state?.mode === "CWL";
  const [text, setText] = useState("");
  const [info, setInfo] = useState<CwDecoded | null>(null);
  const [on, setOn] = useState(true);
  const [lock, setLock] = useState<{ locked: boolean; hz: number }>(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCK_KEY) ?? "") as { locked: boolean; hz: number };
    } catch {
      return { locked: false, hz: 600 };
    }
  });
  const boxRef = useRef<HTMLDivElement>(null);
  const afc = useSignal(afcOn);
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem(KIND_KEY) === "deepcw" ? "deepcw" : "klassiek"));
  const [deepText, setDeepText] = useState("");
  const [deepPending, setDeepPending] = useState("");
  const [deepState, setDeepState] = useState<{ ready: boolean; error?: string }>({ ready: false });
  const [deepTone, setDeepTone] = useState<{ hz: number; locked: boolean } | null>(null);
  const rxRef = useRef<DeepCwReceiver | null>(null);
  const wantRef = useRef({ hz: 600, fixed: false });
  wantRef.current = { hz: lock.locked ? lock.hz : (state?.cwPitchHz ?? 600), fixed: lock.locked };

  const chooseKind = (k: Kind) => {
    setKind(k);
    try {
      localStorage.setItem(KIND_KEY, k);
    } catch {
      /* niet erg */
    }
  };

  // DeepCW: neurale decoder op de ontvangen audio (model draait in een worker)
  useEffect(() => {
    if (!on || kind !== "deepcw") return;
    let dead = false;
    let offAudio: (() => void) | null = null;
    let timer = 0;
    setDeepState({ ready: false });
    void import("../engine/deepcw/receiver").then(({ DeepCwReceiver }) => {
      if (dead) return;
      const rx = new DeepCwReceiver(
        (t) => {
          if (t.committed) setDeepText((x) => (x + t.committed).slice(-6000));
          setDeepPending(t.pending);
        },
        (st) => setDeepState(st),
      );
      rxRef.current = rx;
      offAudio = engine.onRxAudio((samples, rate) => {
        const m = engine.mox.get();
        if (m.mox || m.tun) return; // eigen uitzending niet decoderen
        rx.setWanted(wantRef.current.hz, wantRef.current.fixed);
        rx.push(samples, rate);
      });
      timer = window.setInterval(() => setDeepTone({ hz: rx.tone, locked: rx.locked }), 500);
    });
    return () => {
      dead = true;
      offAudio?.();
      window.clearInterval(timer);
      rxRef.current?.stop();
      rxRef.current = null;
      setDeepPending("");
    };
  }, [engine, on, kind]);

  useEffect(() => {
    if (!on) return;
    engine.setCwDecoderTone(lock.locked, lock.hz);
    const off = engine.onCwDecode((f) => {
      setInfo(f);
      if (!lock.locked) cwAfcStep(engine, f);
      if (f.text) setText((t) => (t + f.text).slice(-6000));
    });
    return off;
  }, [engine, on, lock]);

  useEffect(() => {
    const el = boxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text, deepText, deepPending]);

  const setLockSaved = (l: { locked: boolean; hz: number }) => {
    setLock(l);
    try {
      localStorage.setItem(LOCK_KEY, JSON.stringify(l));
    } catch {
      /* niet erg */
    }
  };

  const onDouble = () => {
    const w = window.getSelection()?.toString().trim().toUpperCase() ?? "";
    if (/^[A-Z0-9/]{3,}$/.test(w) && /\d/.test(w)) pickCall(w);
  };

  return (
    <div className={compact ? "cwdec compact" : "cwdec"}>
      <div className="row wrap cwdec-head">
        <label className="row">
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
          {T("decoder")}
        </label>
        <select
          value={kind}
          onChange={(e) => chooseKind(e.target.value as Kind)}
          title={T("Klassiek: direct, meet de snelheid. DeepCW: neuraal netwerk, veel beter bij zwakke signalen, QSB en stations ernaast; tekst ~2 s later.")}
        >
          <option value="klassiek">{T("klassiek")}</option>
          <option value="deepcw">{T("DeepCW")}</option>
        </select>
        {kind === "deepcw" && on && (
          <span className={`small ${deepState.error ? "warn" : "dim"}`}>
            {deepState.error
              ? T("DeepCW: {0}", deepState.error)
              : !deepState.ready
                ? T("model laden…")
                : deepTone
                  ? T("{0} {1} Hz", deepTone.locked ? "volgt" : T("zoekt rond"), deepTone.hz)
                  : ""}
          </span>
        )}
        <span className="mono small">
          {info && info.wpm > 0 ? T("{0} wpm", info.wpm) : T("— wpm")} · {info ? T("{0} dB", info.snrDb.toFixed(0)) : "—"}
          {info?.pitchHz ? T(" · {0} Hz", info.pitchHz) : ""}
        </span>
        {!compact && (
          <>
            <label className="row" title={T("Uit = de decoder volgt de CW-toonhoogte en zoekt zelf. Aan = alleen deze toon")}>
              <input type="checkbox" checked={lock.locked} onChange={(e) => setLockSaved({ ...lock, locked: e.target.checked })} />
              {T("toon vast")}
            </label>
            {lock.locked && (
              <input
                className="num"
                value={lock.hz}
                onChange={(e) => setLockSaved({ ...lock, hz: Number(e.target.value.replace(/\D/g, "")) || 600 })}
                title={T("Toon in Hz (200…3000)")}
              />
            )}
          </>
        )}
        <label className="row" title={T("AFC: de VFO volgt het signaal binnen de filterbandbreedte, zodat je ook precies op zijn frequentie zendt. Werkt niet met 'toon vast'.")}>
          <input type="checkbox" checked={afc} disabled={lock.locked} onChange={(e) => setAfc(e.target.checked)} />
          {T("AFC")}
        </label>
        <button
          className="ghost"
          disabled={!info || !isCw}
          onClick={() => info && cwAfcStep(engine, info, true)}
          title={T("Eenmalig nuldraaien op het signaal dat de decoder nu volgt")}
        >
          {T("nuldraaien")}
        </button>
        <button
          className="ghost"
          onClick={() => {
            setText("");
            setDeepText("");
            setDeepPending("");
            rxRef.current?.reset();
          }}
        >
          {T("wis")}
        </button>
        {!isCw && <span className="dim small">{T("werkt bij CWU/CWL")}</span>}
      </div>
      <div className="cwdec-text mono" ref={boxRef} onDoubleClick={onDouble} title={T("Dubbelklik op een call = in het Log-venster")}>
        {kind === "deepcw" ? (
          deepText || deepPending ? (
            <>
              {deepText}
              <span className="cwdec-pending">{deepPending}</span>
            </>
          ) : (
            <span className="dim">{isCw ? T("DeepCW luistert; tekst verschijnt na ~2 s.") : T("Zet de radio op CW om te decoderen.")}</span>
          )
        ) : (
          text || <span className="dim">{isCw ? T("Gedecodeerde CW verschijnt hier.") : T("Zet de radio op CW om te decoderen.")}</span>
        )}
      </div>
    </div>
  );
}

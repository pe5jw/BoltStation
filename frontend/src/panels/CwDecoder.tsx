import { useEffect, useRef, useState } from "react";
import { afcOn, cwAfcStep, setAfc } from "../engine/afc";
import { useEngine, useSignal } from "../engine/hooks";
import type { CwDecoded } from "../engine/wire";
import { pickCall } from "./Digital";

// CW-decoder van de engine. Werkt als de radio op CWU/CWL staat.
// Dubbelklik op een call = in het Log-venster (en als tegenstation in het CW-venster).

const LOCK_KEY = "boltstation.cwDecLock";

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
  }, [text]);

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
          decoder
        </label>
        <span className="mono small">
          {info && info.wpm > 0 ? `${info.wpm} wpm` : "— wpm"} · {info ? `${info.snrDb.toFixed(0)} dB` : "—"}
          {info?.pitchHz ? ` · ${info.pitchHz} Hz` : ""}
        </span>
        {!compact && (
          <>
            <label className="row" title="Uit = de decoder volgt de CW-toonhoogte en zoekt zelf. Aan = alleen deze toon">
              <input type="checkbox" checked={lock.locked} onChange={(e) => setLockSaved({ ...lock, locked: e.target.checked })} />
              toon vast
            </label>
            {lock.locked && (
              <input
                className="num"
                value={lock.hz}
                onChange={(e) => setLockSaved({ ...lock, hz: Number(e.target.value.replace(/\D/g, "")) || 600 })}
                title="Toon in Hz (200…3000)"
              />
            )}
          </>
        )}
        <label className="row" title="AFC: de VFO volgt het signaal binnen de filterbandbreedte, zodat je ook precies op zijn frequentie zendt. Werkt niet met 'toon vast'.">
          <input type="checkbox" checked={afc} disabled={lock.locked} onChange={(e) => setAfc(e.target.checked)} />
          AFC
        </label>
        <button
          className="ghost"
          disabled={!info || !isCw}
          onClick={() => info && cwAfcStep(engine, info, true)}
          title="Eenmalig nuldraaien op het signaal dat de decoder nu volgt"
        >
          nuldraaien
        </button>
        <button className="ghost" onClick={() => setText("")}>
          wis
        </button>
        {!isCw && <span className="dim small">werkt bij CWU/CWL</span>}
      </div>
      <div className="cwdec-text mono" ref={boxRef} onDoubleClick={onDouble} title="Dubbelklik op een call = in het Log-venster">
        {text || <span className="dim">{isCw ? "Gedecodeerde CW verschijnt hier." : "Zet de radio op CW om te decoderen."}</span>}
      </div>
    </div>
  );
}

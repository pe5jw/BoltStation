import { useState } from "react";
import { useEngine, useSignal } from "../engine/hooks";
import { tuneStep } from "../engine/tuning";

import { T } from "../i18n";
// Split: ontvangen op de VFO, zenden op een andere frequentie.

// Offsets per mode: CW (en RTTY/digi) 1…10 kHz, SSB/spraak 8…20 kHz. Keuze per mode onthouden.
const OFFSETS: Record<"cw" | "voice", number[]> = {
  cw: [1000, 2000, 3000, 4000, 5000, 10000],
  voice: [8000, 10000, 12000, 14000, 16000, 18000, 20000],
};
const family = (mode: string | undefined) =>
  mode === "USB" || mode === "LSB" || mode === "AM" || mode === "SAM" || mode === "FM" || mode === "DSB" ? "voice" : "cw";
export const splitOffsets = (mode: string | undefined) => OFFSETS[family(mode)];
const key = (mode: string | undefined) => `boltstation.splitOffset.${family(mode)}`;
export const splitOffset = (mode: string | undefined) => {
  const list = splitOffsets(mode);
  const v = Number(localStorage.getItem(key(mode)));
  return list.includes(v) ? v : list[0];
};

const fmt = (hz: number) => {
  const t = (hz / 1e6).toFixed(6);
  return t.slice(0, -3) + "." + t.slice(-3);
};
const fmtOff = (d: number) => `up ${d / 1000}`;

/** compact: de afstandskeuze alleen tonen als split aan staat (alles op één regel). */
export function SplitControl({ compact = false }: { compact?: boolean }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const mox = useSignal(engine.mox);
  const step = useSignal(tuneStep);
  const [, rerender] = useState(0);
  const [editing, setEditing] = useState(false);
  if (!state) return null;
  const connected = state.status === "Connected";
  const tx = mox.mox || mox.tun;
  const on = !!state.splitEnabled;
  const txHz = state.splitTxHz || state.vfoHz;
  const off = splitOffset(state.mode);
  const offsets = splitOffsets(state.mode);
  const delta = txHz - state.vfoHz;

  const toggle = () => void engine.setSplit(!on, !on ? state.vfoHz + off : undefined);
  const chooseOff = (v: number) => {
    localStorage.setItem(key(state.mode), String(v));
    rerender((x) => x + 1);
    if (on) void engine.setSplitTx(state.vfoHz + v);
  };

  return (
    <div className={`row wrap split ${compact ? "split-compact" : ""}`}>
      <button
        className={on ? "on split-btn" : "split-btn"}
        disabled={!connected || tx}
        onClick={toggle}
        title={T("Split: ontvangen op de VFO, zenden op de TX-frequentie (niet tijdens zenden te wisselen)")}
      >
        {T("SPLIT")}
      </button>
      {(!compact || on) && (
        <select value={off} onChange={(e) => chooseOff(Number(e.target.value))} title={T("Afstand van de TX-frequentie bij het aanzetten van split")}>
          {offsets.map((v) => (
            <option key={v} value={v}>
              {fmtOff(v)}
            </option>
          ))}
        </select>
      )}
      {on &&
        (editing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const v = parseFloat(String(new FormData(e.currentTarget).get("f")).replace(",", "."));
              if (Number.isFinite(v)) void engine.setSplitTx(v < 100 ? v * 1e6 : v * 1e3);
              setEditing(false);
            }}
          >
            <input name="f" className="split-input" autoFocus placeholder={T("MHz of kHz")} onBlur={() => setEditing(false)} />
          </form>
        ) : (
          <span
            className={`split-tx mono ${tx ? "warn" : ""}`}
            title={T("TX-frequentie. Muiswiel = verstellen met de stap · dubbelklik = typen · Shift+klik of Shift+slepen in het spectrum = split aan en hier zenden · rode TX-streep verslepen = zendfrequentie schuiven")}
            onWheel={(e) => {
              if (e.ctrlKey || tx) return;
              e.stopPropagation();
              void engine.setSplitTx(txHz + (e.deltaY < 0 ? step : -step));
            }}
            onDoubleClick={() => !tx && setEditing(true)}
          >
            {T("TX")}{" "}{fmt(txHz)} <span className="dim">({delta >= 0 ? "+" : ""}{(delta / 1000).toFixed(2)} {T("kHz)")}</span>
          </span>
        ))}
      {on && (
        <>
          <button className="ghost" disabled={tx} onClick={() => void engine.setSplitTx(state.vfoHz)} title={T("TX-frequentie gelijk aan de VFO (A=B)")}>
            A=B
          </button>
          <button
            className="ghost"
            disabled={tx}
            onClick={() => {
              const rx = state.vfoHz;
              void engine.setVfo(txHz);
              void engine.setSplitTx(rx);
            }}
            title={T("Ontvangst- en zendfrequentie omwisselen (A↔B), bv. om even op de TX-frequentie te luisteren")}
          >
            A↔B
          </button>
        </>
      )}
    </div>
  );
}

import { useState } from "react";
import { useEngine, useSignal } from "../engine/hooks";
import { tuneStep } from "../engine/tuning";

// Split: ontvangen op de VFO, zenden op een andere frequentie.

const OFFSET_KEY = "boltstation.splitOffset";
export const SPLIT_OFFSETS = [-1000, 1000, 2000, 3000, 5000, 10000];
export const splitOffset = () => {
  const v = Number(localStorage.getItem(OFFSET_KEY));
  return SPLIT_OFFSETS.includes(v) ? v : 1000;
};

const fmt = (hz: number) => {
  const t = (hz / 1e6).toFixed(6);
  return t.slice(0, -3) + "." + t.slice(-3);
};
const fmtOff = (d: number) => `${d >= 0 ? "up" : "dn"} ${Math.abs(d) / 1000}`;

export function SplitControl() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const mox = useSignal(engine.mox);
  const step = useSignal(tuneStep);
  const [off, setOff] = useState(splitOffset());
  const [editing, setEditing] = useState(false);
  if (!state) return null;
  const connected = state.status === "Connected";
  const tx = mox.mox || mox.tun;
  const on = !!state.splitEnabled;
  const txHz = state.splitTxHz || state.vfoHz;
  const delta = txHz - state.vfoHz;

  const toggle = () => void engine.setSplit(!on, !on ? state.vfoHz + off : undefined);
  const chooseOff = (v: number) => {
    setOff(v);
    localStorage.setItem(OFFSET_KEY, String(v));
    if (on) void engine.setSplitTx(state.vfoHz + v);
  };

  return (
    <div className="row wrap split">
      <button
        className={on ? "on split-btn" : "split-btn"}
        disabled={!connected || tx}
        onClick={toggle}
        title="Split: ontvangen op de VFO, zenden op de TX-frequentie (niet tijdens zenden te wisselen)"
      >
        SPLIT
      </button>
      <select value={off} onChange={(e) => chooseOff(Number(e.target.value))} title="Afstand van de TX-frequentie bij het aanzetten van split">
        {SPLIT_OFFSETS.map((v) => (
          <option key={v} value={v}>
            {fmtOff(v)}
          </option>
        ))}
      </select>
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
            <input name="f" className="split-input" autoFocus placeholder="MHz of kHz" onBlur={() => setEditing(false)} />
          </form>
        ) : (
          <span
            className={`split-tx mono ${tx ? "warn" : ""}`}
            title="TX-frequentie. Muiswiel = verstellen met de stap · dubbelklik = typen · Shift+klik in het spectrum = hier zenden"
            onWheel={(e) => {
              if (e.ctrlKey || tx) return;
              e.stopPropagation();
              void engine.setSplitTx(txHz + (e.deltaY < 0 ? step : -step));
            }}
            onDoubleClick={() => !tx && setEditing(true)}
          >
            TX {fmt(txHz)} <span className="dim">({delta >= 0 ? "+" : ""}{(delta / 1000).toFixed(2)} kHz)</span>
          </span>
        ))}
      {on && (
        <>
          <button className="ghost" disabled={tx} onClick={() => void engine.setSplitTx(state.vfoHz)} title="TX-frequentie gelijk aan de VFO (A=B)">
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
            title="Ontvangst- en zendfrequentie omwisselen (A↔B), bv. om even op de TX-frequentie te luisteren"
          >
            A↔B
          </button>
        </>
      )}
    </div>
  );
}

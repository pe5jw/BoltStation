import { useEffect, useState } from "react";
import { getIoBoard, ioCommand, type IoBoardBand, type IoBoardView, setIoAntenna } from "../engine/extras";
import { useEngine, useSignal } from "../engine/hooks";

import { T } from "../i18n";
// HL2 IO-board (Instellingen → Hardware): status, antenne per band, tuner en uitgangen.
// De engine stuurt frequentie, mode en antennekeuze zelf naar het board bij elke
// wissel; hier stel je alleen in wat er per band moet gebeuren.

const TUNING: Record<string, string> = {
  idle: "rust",
  waiting: T("wacht op zenden…"),
  tuning: T("stemt af…"),
  finishing: T("rondt af…"),
  failed: "mislukt",
};

const ANT = Array.from({ length: 16 }, (_, i) => i);

export function IoBoardPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";
  const [v, setV] = useState<IoBoardView | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let alive = true;
    const tick = () =>
      getIoBoard(engine)
        .then((x) => {
          if (!alive) return;
          setV(x);
          setErr("");
        })
        .catch((e) => alive && setErr(String(e.message ?? e)));
    void tick();
    const t = window.setInterval(tick, 1000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [engine]);

  const cmd = async (action: "tune" | "cancel" | "bypass" | "outputs", outputs = 0) => {
    try {
      setV(await ioCommand(engine, action, outputs));
      setMsg("");
    } catch (e) {
      setMsg(String((e as Error).message ?? e));
    }
  };
  const ant = async (b: IoBoardBand) => {
    try {
      const bands = await setIoAntenna(engine, b);
      setV((x) => (x ? { ...x, bands } : x));
      setMsg("");
    } catch (e) {
      setMsg(String((e as Error).message ?? e));
    }
  };

  if (err) return <p className="warn small">{err}</p>;
  if (!v) return <p className="dim small">{T("laden…")}</p>;
  const s = v.status;
  if (!s.supported) return <p className="dim small">{T("Alleen met een Hermes-Lite 2 die verbonden is.")}</p>;
  if (!s.present)
    return (
      <p className="dim small">
        {T("Geen IO-board gevonden")}{s.error ? ` (${s.error})` : ""}{T(". Zit het board erop en is de HL2-firmware recent genoeg, dan verschijnt het hier vanzelf na het verbinden.")}
      </p>
    );

  const busyTuner = v.tuning !== "idle" && v.tuning !== "failed";
  return (
    <div className="agc-full">
      <div className="row wrap small">
        <span className="ok">{T("IO-board gevonden")}</span>
        <span className="dim">
          {T("hardware v")}{s.hardwareVersion} {T("· firmware")}{" "}{s.firmwareMajor}.{s.firmwareMinor}
          {s.frequencyHz ? T(" · board op {0} MHz", (s.frequencyHz / 1e6).toFixed(3)) : ""}
        </span>
        {s.fault !== 0 && <span className="warn">{T("storing (code")}{" "}{s.fault})</span>}
        {s.error && <span className="warn">{s.error}</span>}
      </div>

      <div className="row wrap">
        <span className="dim">{T("ingangen")}</span>
        <span className="row io-bits">
          {[0, 1, 2, 3, 4, 5].map((b) => (
            <span key={b} className={`bit ${s.inputs & (1 << b) ? "on" : ""}`} title={T("ingang {0}", b + 1)}>
              {b + 1}
            </span>
          ))}
        </span>
        <span className="sep" />
        <span className="dim">{T("uitgangen")}</span>
        <span className="row io-bits">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((b) => {
            const reserved = (s.reservedOutputs & (1 << b)) !== 0;
            const on = (s.outputs & (1 << b)) !== 0;
            return (
              <button
                key={b}
                className={`bit ${on ? "on" : ""}`}
                disabled={off || reserved || s.fault !== 0 || busyTuner}
                title={reserved ? T("Deze pin gebruikt de firmware zelf") : on ? T("Uitgang {0} uitzetten", b + 1) : T("Uitgang {0} aanzetten", b + 1)}
                onClick={() => cmd("outputs", s.outputs ^ (1 << b))}
              >
                {b + 1}
              </button>
            );
          })}
        </span>
      </div>

      <div className="row wrap">
        <span className="dim">{T("tuner")}</span>
        <span className={v.tuning === "failed" ? "warn" : busyTuner ? "on-label" : ""}>
          {TUNING[v.tuning] ?? v.tuning}
          {v.tunerError ? `: ${v.tunerError}` : ""}
        </span>
        <button disabled={off || busyTuner || s.fault !== 0} onClick={() => cmd("tune")} title={T("Afstemcyclus: de engine zendt kort een draaggolf")}>
          {T("afstemmen")}
        </button>
        <button disabled={off || !busyTuner} onClick={() => cmd("cancel")}>
          {T("afbreken")}
        </button>
        <button disabled={off || busyTuner || s.fault !== 0} className="ghost" onClick={() => cmd("bypass")} title={T("Tuner overbruggen")}>
          {T("bypass")}
        </button>
      </div>
      {msg && <div className="warn small">{msg}</div>}

      <table className="hw-bands" style={{ marginTop: "0.4em" }}>
        <thead>
          <tr>
            <th>{T("band")}</th>
            <th>{T("antenne ontvangen")}</th>
            <th>{T("antenne zenden")}</th>
          </tr>
        </thead>
        <tbody>
          {v.bands.map((b) => (
            <tr key={b.band}>
              <td>{b.band}</td>
              <td>
                <select value={b.rxAntenna} disabled={off} onChange={(e) => ant({ ...b, rxAntenna: Number(e.target.value) })}>
                  {ANT.map((a) => (
                    <option key={a} value={a}>
                      {a === 0 ? T("standaard") : a}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <select value={b.txAntenna} disabled={off} onChange={(e) => ant({ ...b, txAntenna: Number(e.target.value) })}>
                  {ANT.map((a) => (
                    <option key={a} value={a}>
                      {a === 0 ? T("standaard") : a}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dim small">
        {T("De engine stuurt frequentie, mode en de antenne van de huidige band zelf naar het board, ook tijdens split. Wat een antennenummer betekent hangt af van je board en de firmware (0 = standaard). Uitgangen en tuner kunnen alleen bij ontvangen en zonder storing.")}
      </p>
    </div>
  );
}

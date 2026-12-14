import { useEffect, useState } from "react";
import { autoCal, type CalResult, type FreqCal, getFreqCal, resetFreqCal, setExtRef, setFreqCalPpm } from "../engine/extras";
import { useEngine, useSignal } from "../engine/hooks";

import { T } from "../i18n";
// Frequentiekalibratie (Instellingen → Hardware).
//  - automatisch: de engine stemt af op een referentiezender, zoekt de draaggolf
//    binnen ±100 ppm, meet over meerdere beelden en past de correctie toe;
//    daarna zet hij VFO, mode, filter en zoom terug;
//  - met de hand: bekende afwijking in ppm (bv. gemeten met een GPSDO);
//  - externe 10 MHz-referentie: de HL2 loopt op een externe klok.

const REFS = [
  { hz: 4_996_000, label: T("RWM 4,996") },
  { hz: 9_996_000, label: T("RWM 9,996") },
  { hz: 14_996_000, label: T("RWM 14,996") },
  { hz: 10_000_000, label: T("WWV 10") },
  { hz: 15_000_000, label: T("WWV 15") },
];

const OUTCOME: Record<CalResult["outcome"], string> = {
  Success: "gelukt",
  Busy: T("kan nu niet"),
  NotConnected: T("radio niet verbonden"),
  CaptureFailed: T("meten mislukt"),
  NoSignal: T("geen draaggolf gevonden"),
  OffsetOutOfRange: T("afwijking groter dan 100 ppm"),
};

const ppmTxt = (p: number) => `${p >= 0 ? "+" : "−"}${Math.abs(p).toFixed(3).replace(".", ",")} ppm`;
const hzTxt = (h: number) => `${h >= 0 ? "+" : "−"}${Math.abs(h).toFixed(1).replace(".", ",")} Hz`;
const num = (s: string) => Number(s.replace(",", "."));

export function FreqCalPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";
  const [cal, setCal] = useState<FreqCal | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [refHz, setRefHz] = useState(() => Number(localStorage.getItem("boltstation.calRef")) || 9_996_000);
  const [custom, setCustom] = useState("");
  const [ppm, setPpm] = useState("");
  const [extPpm, setExtPpm] = useState("");
  const [armReset, setArmReset] = useState(false);

  useEffect(() => {
    getFreqCal(engine)
      .then((c) => {
        setCal(c);
        setExtPpm(c.externalReference.ppm.toFixed(3).replace(".", ","));
      })
      .catch((e) => setMsg({ text: String(e.message ?? e), bad: true }));
  }, [engine, off]);

  const run = async () => {
    setBusy(true);
    setMsg({ text: `meten op ${(refHz / 1e6).toFixed(3)} MHz… (de radio stemt even af en komt daarna terug)` });
    try {
      const r = await autoCal(engine, refHz);
      setMsg(
        r.outcome === "Success"
          ? { text: `gelukt: gemeten afwijking ${hzTxt(r.offsetHz ?? 0)} op ${(refHz / 1e6).toFixed(3)} MHz, correctie toegepast` }
          : { text: `${OUTCOME[r.outcome] ?? r.outcome}: ${r.message}`, bad: true },
      );
      setCal(await getFreqCal(engine));
    } catch (e) {
      setMsg({ text: String((e as Error).message ?? e), bad: true });
    } finally {
      setBusy(false);
    }
  };

  const wrap = async (f: () => Promise<FreqCal>, okText: string) => {
    try {
      const c = await f();
      setCal(c);
      setMsg({ text: okText });
    } catch (e) {
      setMsg({ text: String((e as Error).message ?? e), bad: true });
    }
  };

  const ext = cal?.externalReference;
  return (
    <div className="agc-full">
      {cal && (
        <table className="cal-table small">
          <tbody>
            <tr>
              <td className="dim">{T("kristal")}</td>
              <td>{ppmTxt(cal.ppm)}</td>
              <td className="dim">= {hzTxt(cal.offsetHzAt10MHz)} {T("op 10 MHz")}</td>
              <td>{!ext?.enabled && <span className="ok">{T("in gebruik")}</span>}</td>
            </tr>
            <tr>
              <td className="dim">{T("externe 10 MHz")}</td>
              <td>{ext ? ppmTxt(ext.ppm) : ""}</td>
              <td className="dim">{ext ? T("= {0} op 10 MHz", hzTxt(ext.offsetHzAt10MHz)) : ""}</td>
              <td>{ext?.enabled && <span className="ok">{T("in gebruik")}</span>}</td>
            </tr>
          </tbody>
        </table>
      )}

      <div className="row wrap" style={{ marginTop: "0.5em" }}>
        <span className="dim">{T("automatisch op")}</span>
        {REFS.map((r) => (
          <button
            key={r.hz}
            className={refHz === r.hz ? "on" : "ghost"}
            disabled={busy}
            onClick={() => {
              setRefHz(r.hz);
              localStorage.setItem("boltstation.calRef", String(r.hz));
            }}
          >
            {r.label}
          </button>
        ))}
        <input
          style={{ width: "7em" }}
          placeholder={T("andere MHz")}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onBlur={() => {
            const mhz = num(custom);
            if (mhz >= 1 && mhz <= 30) {
              setRefHz(Math.round(mhz * 1e6));
              localStorage.setItem("boltstation.calRef", String(Math.round(mhz * 1e6)));
            }
          }}
        />
        <button disabled={off || busy || !!ext?.enabled} onClick={run} title={ext?.enabled ? T("Niet met de externe referentie aan") : undefined}>
          {busy ? T("meten…") : T("kalibreren op {0} MHz", (refHz / 1e6).toFixed(3))}
        </button>
      </div>

      <div className="row wrap">
        <span className="dim">{T("met de hand")}</span>
        <input style={{ width: "6em" }} placeholder={T("ppm")} value={ppm} onChange={(e) => setPpm(e.target.value)} />
        <span className="dim">{T("ppm")}</span>
        <button disabled={off || !Number.isFinite(num(ppm)) || ppm.trim() === ""} onClick={() => wrap(() => setFreqCalPpm(engine, num(ppm)), T("correctie ingesteld"))}>
          {T("instellen")}
        </button>
        <button
          className={armReset ? "warn" : "ghost"}
          disabled={off}
          onClick={() => {
            if (!armReset) {
              setArmReset(true);
              window.setTimeout(() => setArmReset(false), 4000);
              return;
            }
            setArmReset(false);
            void wrap(() => resetFreqCal(engine), T("correctie teruggezet naar 0"));
          }}
        >
          {armReset ? T("klik nogmaals: terug naar 0") : T("terugzetten")}
        </button>
      </div>

      <div className="row wrap">
        <label className="row">
          <input
            type="checkbox"
            disabled={off}
            checked={!!ext?.enabled}
            onChange={(e) => wrap(() => setExtRef(engine, { enabled: e.target.checked }), e.target.checked ? T("externe referentie aan") : T("externe referentie uit"))}
          />
          {T("externe 10 MHz-referentie")}
        </label>
        <span className="dim">{T("correctie")}</span>
        <input style={{ width: "6em" }} value={extPpm} onChange={(e) => setExtPpm(e.target.value)} />
        <span className="dim">{T("ppm")}</span>
        <button disabled={off || !Number.isFinite(num(extPpm))} onClick={() => wrap(() => setExtRef(engine, { ppm: num(extPpm) }), T("correctie externe referentie ingesteld"))}>
          {T("instellen")}
        </button>
      </div>

      {msg && <div className={msg.bad ? "warn small" : "ok small"}>{msg.text}</div>}
      <p className="dim small">
        <b>{T("Automatisch")}</b>{T(": kies een zender die je goed hoort. RWM (Moskou) en WWV (VS) zenden een draaggolf op een exacte frequentie; in Nederland is RWM meestal het best te horen. De engine stemt er even op af, zoekt de draaggolf, past de correctie toe en zet daarna frequentie, mode, filter en zoom terug.")}{" "}<b>{T("Met de hand")}</b>{T(": vul een bekende correctie in (zelfde getal en teken als in Thetis of piHPSDR). Grens ±100 ppm.")}{" "}<b>{T("Externe 10 MHz")}</b>{T(": alleen als je HL2 aan een externe klok (GPSDO) hangt; dan geldt de correctie in die regel.")}
      </p>
    </div>
  );
}

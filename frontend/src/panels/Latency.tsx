import { useEffect, useState } from "react";
import { useEngine, useSignal } from "../engine/hooks";
import { fetchLatency, tapsOf, WINDOW_NAMES, type LatencyPart, type LatencyReport } from "../engine/latency";
import { T } from "../i18n";

// Vertraging zenden en ontvangen: optelsom per stap, live waar de engine het meet,
// met de instellingen die er het meest aan doen.

const ms = (v: number) => `${Math.round(v)} ms`;

/** Haalt elke 2 s een nieuwe schatting op zolang `on`. */
export function useLatency(on = true) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const [rep, setRep] = useState<LatencyReport | null>(null);
  const connected = state?.status === "Connected";
  useEffect(() => {
    if (!on || !connected) return;
    let stop = false;
    const tick = () => fetchLatency(engine).then((r) => !stop && setRep(r)).catch(() => {});
    void tick();
    const t = window.setInterval(tick, 2000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
    // state verandert vaak; alleen de instellingen die de schatting raken tellen
  }, [engine, on, connected, state?.txFilterPhase, state?.rxFilterPhase, state?.txFilterWindow, state?.rxFilterWindow, state?.cfc, state?.dexp]); // eslint-disable-line react-hooks/exhaustive-deps
  return connected ? rep : null;
}

export const latencyTitle = (parts: LatencyPart[]) => parts.map((p) => `${T(p.label)}: ${ms(p.ms)}${p.live ? ` (${T("live")})` : ""}`).join("\n");

function Table({ title, parts, total }: { title: string; parts: LatencyPart[]; total: number }) {
  return (
    <table className="lat-table">
      <thead>
        <tr>
          <th>{title}</th>
          <th className="num">≈ {ms(total)}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {parts.map((p) => (
          <tr key={p.label}>
            <td>
              {T(p.label)}
              {p.live && <span className="lat-live"> {T("live")}</span>}
            </td>
            <td className="num">{ms(p.ms)}</td>
            <td className="dim small">{p.tip ? T(p.tip) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function LatencySection() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const rep = useLatency(true);
  const off = state?.status !== "Connected";
  const cfc = state?.cfc;
  const taps = (dir: "rx" | "tx") => (
    <span className="row">
      {WINDOW_NAMES.map((w) => (
        <button
          key={w}
          disabled={off}
          className={tapsOf(dir === "rx" ? state?.rxFilterWindow : state?.txFilterWindow) === tapsOf(w) ? "on" : ""}
          onClick={() => void engine.setFilterWindow(dir, w)}
          title={T("Meer taps = steilere filterflanken, maar bij een lineair filter meer vertraging")}
        >
          {tapsOf(w)}
        </button>
      ))}
    </span>
  );
  const phase = (dir: "rx" | "tx") => {
    const cur = (dir === "rx" ? state?.rxFilterPhase : state?.txFilterPhase) ?? "Linear";
    return (
      <span className="row">
        {(["Linear", "Minimum"] as const).map((p) => (
          <button key={p} disabled={off} className={cur === p ? "on" : ""} onClick={() => void engine.setFilterPhase(dir, p)}>
            {p === "Linear" ? T("lineair") : T("minimaal")}
          </button>
        ))}
      </span>
    );
  };
  const lowTx = () => {
    void engine.setFilterPhase("tx", "Minimum");
    void engine.setFilterWindow("tx", "Normal");
    if (cfc?.enabled && (cfc.fftSize ?? 16384) > 4096) void engine.setCfc({ ...cfc, fftSize: 4096 });
  };

  return (
    <div className="latency">
      {!rep ? (
        <p className="dim small">{off ? T("Verbind met de radio om de vertraging te zien.") : T("laden…")}</p>
      ) : (
        <>
          <div className="lat-cols">
            <Table title={T("Zenden: spraak → zender")} parts={rep.tx} total={rep.txMs} />
            <Table title={T("Ontvangen: antenne → luidspreker")} parts={rep.rx} total={rep.rxMs} />
          </div>
          <p className="dim small">
            {T("Met MON hoor je je eigen stem ongeveer {0} later dan je spreekt: de zendvertraging plus de uitgang van de monitor. Op de zender zelf is het dus iets minder.", ms(rep.txMs + rep.monExtraMs))}{" "}
            {T("Berekend uit de instellingen; regels met \"live\" meet de engine terwijl je werkt.")}
          </p>
        </>
      )}
      <div className="lat-ctl">
        <span className="dim">{T("TX-filter")}</span>
        {phase("tx")}
        {taps("tx")}
      </div>
      <div className="lat-ctl">
        <span className="dim">{T("RX-filter")}</span>
        {phase("rx")}
        {taps("rx")}
      </div>
      {cfc?.enabled && (
        <div className="lat-ctl">
          <span className="dim">{T("CFC-FFT")}</span>
          <span className="row">
            {[2048, 4096, 8192, 16384].map((f) => (
              <button key={f} disabled={off} className={(cfc.fftSize ?? 16384) === f ? "on" : ""} onClick={() => void engine.setCfc({ ...cfc, fftSize: f })}>
                {f}
              </button>
            ))}
          </span>
        </div>
      )}
      <div className="row wrap">
        <button disabled={off} onClick={lowTx} title={T("TX-filter minimale fase met 2048 taps, en de CFC op FFT 4096 als die aan staat. Ontvangen blijft zoals het is.")}>
          {T("zenden: lage vertraging")}
        </button>
        <span className="dim small">
          {T("Minimale fase klinkt bij spraak hetzelfde. Voor RTTY, PSK en FT8 is lineair beter; bij ontvangen laten we de keuze daarom aan jou.")}
        </span>
      </div>
    </div>
  );
}

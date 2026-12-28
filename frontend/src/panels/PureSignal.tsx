// PureSignal: de engine meet het eigen zendsignaal terug en vervormt het vooraf
// zo dat de eindtrap er schoner uitkomt. De Hermes-Lite 2 heeft er geen extra
// hardware voor nodig: hij hoort zijn eigen signaal via de ontvanger.

import { useEffect, useRef, useState } from "react";
import type { EngineState } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import type { PsMeters } from "../engine/wire";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";

/** Buiten dit venster keurt de kalibratie metingen af (zoals Thetis). */
const FB_LOW = 128;
const FB_HIGH = 181;
const FB_MAX = 256;
/** De tweetoontest stopt vanzelf: de zender mag niet blijven hangen. */
const TWO_TONE_MAX_S = 20;
const DEF = { moxDelaySec: 0.2, loopDelaySec: 0, ampDelayNs: 150 };

type PsLevel = "off" | "wait" | "busy" | "ok" | "bad";

function psStatus(s: EngineState | null, m: PsMeters | null, keyed: boolean): { level: PsLevel; text: string } {
  if (!s?.psEnabled) return { level: "off", text: T("uit") };
  if (s.psCalibrationStalled) return { level: "bad", text: T("kalibratie lukt niet") };
  const correcting = m?.correcting ?? s.psCorrecting ?? false;
  if (correcting) return { level: "ok", text: keyed ? T("corrigeert") : T("klaar: correctie geladen") };
  if (!keyed) return { level: "wait", text: T("wacht op zenden") };
  return { level: "busy", text: T("meet…") };
}

/** Knop naast MON in het TRX-scherm: PureSignal aan/uit; groen als er gecorrigeerd wordt. */
export function PsButton() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const m = useSignal(engine.psMeters);
  const { mox, tun } = useSignal(engine.mox);
  const st = psStatus(state, m, mox || tun);
  return (
    <button
      disabled={state?.status !== "Connected"}
      className={`ps-btn ${state?.psEnabled ? "on" : ""} ps-${st.level}`}
      onClick={() => void engine.setPs(!state?.psEnabled)}
      title={`${T("PureSignal: maakt je zendsignaal schoner. Meer in Instellingen → PureSignal.")}\n${T("Nu: {0}", st.text)}`}
    >
      PS
    </button>
  );
}

function FeedbackMeter({ m }: { m: PsMeters | null }) {
  const v = m ? Math.max(0, Math.min(FB_MAX, m.feedback)) : 0;
  const good = v >= FB_LOW && v <= FB_HIGH;
  const pct = (x: number) => `${(x / FB_MAX) * 100}%`;
  return (
    <div className="row wrap">
      <span className="ps-label">{T("terugkoppeling")}</span>
      <div className="ps-meter" title={T("Niveau van het teruggemeten signaal. Goed is binnen het omrande vak ({0}–{1}).", FB_LOW, FB_HIGH)}>
        <div className={`bar ${good ? "good" : ""}`} style={{ width: pct(v) }} />
        <div className="zone" style={{ left: pct(FB_LOW), width: pct(FB_HIGH - FB_LOW) }} />
      </div>
      <span className="mono small">{m ? Math.round(v) : "—"}</span>
      {m && v > 0 && !good && <span className="dim small">{v < FB_LOW ? T("te zacht") : T("te hard")}</span>}
    </div>
  );
}

export function PureSignalPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const m = useSignal(engine.psMeters);
  const { mox, tun } = useSignal(engine.mox);
  const [msg, setMsg] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null); // seconden tot de tweetoon stopt
  const testing = useRef(false);

  const off = state?.status !== "Connected";
  const on = !!state?.psEnabled;
  const auto = state?.psAuto ?? true;
  const keyed = mox || tun;
  const st = psStatus(state, m, keyed);

  /** Commando geven; geeft de engine een fout, dan die tonen. */
  const run = async (p: Promise<unknown>, ok?: string) => {
    try {
      const r = await p;
      setMsg(r === null ? engine.lastError.get() : (ok ?? null));
      return r !== null;
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
      return false;
    }
  };

  const stopTest = () => {
    if (!testing.current) return;
    testing.current = false;
    setLeft(null);
    void run(engine.setTwoTone(false));
  };
  const startTest = async () => {
    testing.current = true; // eerst: sluit het venster tijdens het verzoek, dan gaat de zender toch uit
    if (await run(engine.setTwoTone(true))) {
      if (testing.current) setLeft(TWO_TONE_MAX_S);
      else void engine.setTwoTone(false);
    } else testing.current = false;
  };

  useEffect(() => {
    if (left === null) return;
    if (left <= 0) {
      stopTest();
      return;
    }
    const t = window.setTimeout(() => setLeft((s) => (s === null ? null : s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [left]); // eslint-disable-line react-hooks/exhaustive-deps

  // zender nooit laten hangen: stoppen bij een ander tabblad of een gesloten venster
  useEffect(() => {
    const gone = () => {
      if (!testing.current) return;
      testing.current = false;
      void fetch(`${engine.baseUrl}/api/tx/twotone`, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
    };
    window.addEventListener("pagehide", gone);
    return () => {
      window.removeEventListener("pagehide", gone);
      gone();
    };
  }, [engine]);

  const peak = state?.psHwPeak ?? 0;
  const peakDefault = state?.psHwPeakDefault ?? 0;
  const attMin = state?.psTxFeedbackAttenuationDbMin ?? 0;
  const autoAtt = state?.psAutoAttenuate ?? true;

  return (
    <div className="panel-body ps-panel">
      <h3>PureSignal</h3>
      <p className="dim small">
        {T("PureSignal meet je eigen zendsignaal terug en vervormt het vooraf, zodat de eindtrap er schoner uitkomt: minder splatter naast je signaal. De Hermes-Lite 2 meet via zijn eigen ontvanger. Een externe eindtrap valt buiten de meting, tenzij je daarvan een sterk verzwakt signaal naar de ontvanger terugvoert.")}
      </p>
      <div className="row wrap">
        <button
          disabled={off || (keyed && !on)}
          className={on ? "on" : ""}
          onClick={() => void run(engine.setPs(!on))}
          title={T("Aanzetten kan alleen als je niet zendt")}
        >
          {on ? T("PureSignal staat aan") : T("PureSignal aanzetten")}
        </button>
        <span className="sep" />
        <button disabled={off} className={auto ? "on" : ""} onClick={() => void run(engine.setPs(on, true))} title={T("Blijft tijdens het zenden meten en bijregelen")}>
          {T("doorlopend")}
        </button>
        <button disabled={off} className={auto ? "" : "on"} onClick={() => void run(engine.setPs(on, false))} title={T("Eén keer meten en die correctie vasthouden; opnieuw met 'nu kalibreren'")}>
          {T("één keer")}
        </button>
      </div>

      <h3>{T("Status")}</h3>
      <div className="agc-custom">
        <div className="row wrap">
          <span className="ps-label">{T("stand")}</span>
          <span className={`ps-state ps-${st.level}`}>{st.text}</span>
        </div>
        <FeedbackMeter m={on ? m : null} />
        <div className="row wrap">
          <span className="ps-label">{T("correctie")}</span>
          <span className="mono small">{on && m?.correcting ? `${m.correctionDb.toFixed(1)} dB` : "—"}</span>
        </div>
      </div>
      {state?.psCalibrationStalled && (
        <p className="warn small">
          {T("De kalibratie komt niet verder. Meestal staat de HW-piek hoger dan het zendsignaal haalt: zet hem hieronder iets boven de gemeten piek, of geef meer drive.")}
        </p>
      )}

      <h3>{T("Kalibreren")}</h3>
      <div className="row wrap">
        <button
          disabled={off || (left === null && (!on || keyed))}
          className={`tx ${left !== null ? "keyed" : ""}`}
          onClick={() => (left !== null ? stopTest() : void startTest())}
          title={T("Zendt twee tonen (700 en 1900 Hz) met het ingestelde vermogen, hooguit {0} seconden", TWO_TONE_MAX_S)}
        >
          {left !== null ? T("STOP ({0} s)", left) : T("tweetoontest (zendt!)")}
        </button>
        <button
          disabled={off || !on}
          onClick={() =>
            void run(
              engine.psRunNow().then((r) => r && (r.started ? r : Promise.reject(new Error(T("Kalibreren kon niet starten."))))),
              T("Kalibratie gestart; hij meet zodra je zendt."),
            )
          }
        >
          {T("nu kalibreren")}
        </button>
        <button disabled={off || !on} onClick={() => void run(engine.psReset(), T("Correctie gewist."))} title={T("Gooit de correctie weg en begint opnieuw")}>
          {T("correctie wissen")}
        </button>
      </div>
      <p className="dim small">
        {T("Gebruik een dummyload of een vrije frequentie. Zet PureSignal aan, start de tweetoontest en wacht tot er 'corrigeert' staat. In doorlopend blijft hij daarna tijdens het spreken bijregelen.")}
      </p>
      {msg && <p className="warn small">{msg}</p>}

      <details>
        <summary>{T("Geavanceerd")}</summary>
        <div className="agc-custom">
          <label className="row" title={T("Regelt de verzwakking zo dat de terugkoppeling in het goede vak komt")}>
            <input type="checkbox" disabled={off} checked={autoAtt} onChange={(e) => void run(engine.setPsAdvanced({ autoAttenuate: e.target.checked }))} />
            {T("terugkoppeling automatisch instellen")}
          </label>
          <Slider label={T("verzwakking")} min={attMin} max={31} value={state?.psTxFeedbackAttenuationDb ?? 0} disabled={off || autoAtt} format={(v) => `${v} dB`}
            title={T("Verzwakking van het teruggemeten signaal. Alleen met de hand als automatisch uit staat.")} onChange={(v) => void run(engine.setPsFeedbackAtten(v))} />
          <Slider label={T("HW-piek")} min={0.05} max={1} step={0.001} value={peak} reset={peakDefault || undefined} disabled={off || !peakDefault} format={(v) => v.toFixed(3)}
            title={T("Hoogste niveau van het zendsignaal voor deze radio. De engine stelt dit tijdens het zenden zelf bij. Dubbelklik = standaard ({0})", peakDefault.toFixed(3))}
            onChange={(v) => void run(engine.setPsAdvanced({ hwPeak: v }))} />
          {on && m && m.maxTxEnvelope > 0 && <span className="dim small">{T("gemeten piek: {0}", m.maxTxEnvelope.toFixed(3))}</span>}
          <Slider label={T("wachttijd na PTT")} min={0.1} max={1} step={0.05} value={state?.psMoxDelaySec ?? DEF.moxDelaySec} reset={DEF.moxDelaySec} disabled={off} format={(v) => `${v.toFixed(2)} s`}
            title={T("Zo lang na het begin van zenden wordt er niet gemeten. Dubbelklik = 0,2 s")} onChange={(v) => void run(engine.setPsAdvanced({ moxDelaySec: v }))} />
          <Slider label={T("pauze tussen metingen")} min={0} max={30} value={state?.psLoopDelaySec ?? DEF.loopDelaySec} reset={DEF.loopDelaySec} disabled={off} format={(v) => `${v} s`}
            title={T("Alleen bij doorlopend. Dubbelklik = 0 s")} onChange={(v) => void run(engine.setPsAdvanced({ loopDelaySec: v }))} />
          <Slider label={T("vertraging eindtrap")} min={0} max={2000} step={10} value={state?.psAmpDelayNs ?? DEF.ampDelayNs} reset={DEF.ampDelayNs} disabled={off} format={(v) => `${v} ns`}
            title={T("Looptijd door de eindtrap. Dubbelklik = 150 ns")} onChange={(v) => void run(engine.setPsAdvanced({ ampDelayNs: v }))} />
          <label className="row" title={T("Corrigeert ook het naijlen van een eindtrap. Standaard uit.")}>
            <input type="checkbox" disabled={off} checked={state?.psMemoryCorrection ?? false} onChange={(e) => void run(engine.setPsAdvanced({ memoryCorrection: e.target.checked }))} />
            {T("geheugencorrectie")}
          </label>
        </div>
      </details>
    </div>
  );
}

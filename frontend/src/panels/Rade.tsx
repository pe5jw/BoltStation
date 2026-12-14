import { useEffect, useRef, useState } from "react";
import { getOperator } from "../engine/cw";
import { loadRade, radeMic, radeSelect, radeStatus, type RadeProtocol, type RadeSettings, type RadeStatus, saveRade } from "../engine/extras";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";
// RADE: de digitale spraakmode van FreeDV (neuraal netwerk). In de engine is
// het de mode "FreeDv" met de RADE-modem actief. De engine onthoudt de
// microfooninstellingen niet, dus BoltStation stuurt ze bij elke activering mee.

/** Mode RADE kiezen: FreeDv + RADE-modem aan (met je call als zendtekst). */
export async function selectRade(engine: ReturnType<typeof useEngine>) {
  const s = loadRade();
  let call = "";
  try {
    call = (await getOperator(engine)).callsign ?? "";
  } catch {
    /* zonder call */
  }
  // Volgorde telt: de engine staat de mode FreeDv alleen toe als er een modem
  // gekozen is. Eerst RADE kiezen, dan pas de mode.
  await radeSelect(engine, true, s.protocol, call);
  await radeMic(engine, s.mic).catch(() => {});
  await engine.setMode("FreeDv");
  return radeStatus(engine);
}

/** Statusregel onder de VFO zolang de radio op RADE staat. */
export function RadeStrip() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const [st, setSt] = useState<RadeStatus | null>(null);
  const [err, setErr] = useState("");
  const [lastCall, setLastCall] = useState<{ call: string; t: number } | null>(null);
  const [proto, setProto] = useState<RadeProtocol>(loadRade().protocol);
  const tried = useRef(false);
  const inRade = state?.mode === "FreeDv" && state.status === "Connected";

  useEffect(() => {
    if (!inRade) {
      tried.current = false;
      return;
    }
    let alive = true;
    const tick = async () => {
      try {
        let s = await radeStatus(engine);
        // FreeDv gekozen via een ander pad (geheugen, CAT): RADE alsnog aanzetten
        if (!s.active && s.available && !tried.current) {
          tried.current = true;
          s = await selectRade(engine);
        }
        if (!alive) return;
        setSt(s);
        setErr("");
        if (s.rxText) setLastCall({ call: s.rxText.trim(), t: Date.now() });
      } catch (e) {
        if (alive) setErr(String((e as Error).message ?? e));
      }
    };
    void tick();
    const t = window.setInterval(tick, 400);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [engine, inRade]);

  if (!inRade) return null;
  const chooseProto = async (p: RadeProtocol) => {
    setProto(p);
    const s = loadRade();
    saveRade({ ...s, protocol: p });
    try {
      const call = (await getOperator(engine).catch(() => ({ callsign: "" }))).callsign;
      setSt(await radeSelect(engine, true, p, call));
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    }
  };
  const micPct = st ? Math.max(0, Math.min(100, ((st.txMicLevelDb + 60) / 60) * 100)) : 0;

  return (
    <div className="row wrap rade-strip">
      <span className="on-label">{T("RADE")}</span>
      {err ? (
        <span className="warn">{err}</span>
      ) : !st ? (
        <span className="dim">…</span>
      ) : !st.available ? (
        <span className="warn" title={T("De engine ({0}) kon de RADE-bibliotheek niet laden. De reden staat in data\\logs\\engine-console.log bij \"RADE native\".", st.rid)}>
          {T("RADE niet geladen door de engine (")}{st.rid}{T(") — reden in data/logs/engine-console.log, zoek op \"RADE native\"")}
        </span>
      ) : !st.active ? (
        <>
          <span className="warn">{T("modem uit")}</span>
          <button onClick={() => selectRade(engine).then(setSt).catch((e) => setErr(String(e.message ?? e)))}>{T("aanzetten")}</button>
        </>
      ) : (
        <>
          <span className={`rade-sync ${st.synced ? "ok" : "dim"}`}>{st.synced ? T("● sync") : T("○ geen sync")}</span>
          <span className="dim">{T("SNR")}</span>
          <span>{st.synced ? T("{0} dB", st.snrDb.toFixed(0)) : "–"}</span>
          {lastCall && (
            <span title={T("Laatst ontvangen callsign (einde-uitzending)")}>
              <span className="dim">{T("gehoord")}</span> <b>{lastCall.call}</b>
            </span>
          )}
          {st.transmitting && (
            <span className="row" title={T("Microfoonniveau naar de RADE-encoder")}>
              <span className="dim">{T("mic")}</span>
              <div className="lvl">
                <div style={{ width: `${micPct}%`, background: st.txMicClip ? "#ff6b4a" : undefined }} />
              </div>
              {st.txMicClip && <span className="warn">{T("te hard")}</span>}
            </span>
          )}
          <span className="dim small">
            {st.protocol ?? ""}
            {st.bandConventionLsb ? T(" · LSB") : T(" · USB")}
          </span>
        </>
      )}
      <span className="sep" />
      {(["Auto", "V1", "V2"] as RadeProtocol[]).map((p) => (
        <button
          key={p}
          className={proto === p ? "on" : "ghost"}
          disabled={p === "V2" && st !== null && !st.v2Available}
          title={
            p === "Auto"
              ? T("Volgt wat er ontvangen wordt (zenden: V1 tot er iets gehoord is)")
              : p === "V2"
                ? st && !st.v2Available
                  ? T("RADE V2 zit niet in deze engine-build")
                  : T("RADE V2 (altijd USB)")
                : T("RADE V1 (de gangbare FreeDV-RADE)")
          }
          onClick={() => chooseProto(p)}
        >
          {p === "Auto" ? T("auto") : p}
        </button>
      ))}
    </div>
  );
}

/** Instellingen → Audio: microfoonvoorbewerking voor RADE. */
export function RadeMicSettings() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const [s, setS] = useState<RadeSettings>(loadRade());
  const set = (p: Partial<RadeSettings["mic"]>) => {
    const n = { ...s, mic: { ...s.mic, ...p } };
    setS(n);
    saveRade(n);
    if (state?.status === "Connected") void radeMic(engine, p).catch(() => {});
  };
  const m = s.mic;
  return (
    <div className="agc-full">
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={m.agcEnabled} onChange={(e) => set({ agcEnabled: e.target.checked })} /> {T("AGC")}
        </label>
        <label className="row">
          <input type="checkbox" checked={m.eqEnabled} onChange={(e) => set({ eqEnabled: e.target.checked })} /> {T("EQ")}
        </label>
      </div>
      {m.agcEnabled && (
        <Slider label={T("AGC-doel")} min={-30} max={-6} value={m.agcTargetDb} reset={-18} format={(v) => `${v} dB`}
          title={T("Gemiddeld microfoonniveau waar de AGC naartoe regelt. Dubbelklik = −18 dB")} onChange={(v) => set({ agcTargetDb: v })} />
      )}
      {m.eqEnabled && (
        <>
          <Slider label={T("laag")} min={-12} max={12} value={m.eqBassDb} reset={0} format={(v) => `${v} dB`} onChange={(v) => set({ eqBassDb: v })} />
          <Slider label={T("midden")} min={-12} max={12} value={m.eqMidDb} reset={0} format={(v) => `${v} dB`} onChange={(v) => set({ eqMidDb: v })} />
          <Slider label={T("hoog")} min={-12} max={12} value={m.eqTrebleDb} reset={0} format={(v) => `${v} dB`} onChange={(v) => set({ eqTrebleDb: v })} />
        </>
      )}
      <p className="dim small">
        {T("Werkt alleen in RADE, vóór de encoder. De microfoon zelf kies je hierboven bij Audio. Uit = de microfoon gaat onbewerkt naar de encoder. Het niveau zie je tijdens het zenden in de RADE-regel onder de VFO; \"te hard\" betekent dat de microfoon oversteurt.")}
      </p>
    </div>
  );
}

import { useEffect, useState } from "react";
import { DEFAULT_DEXP, type DexpConfig } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";
// DEXP: ruispoort (downward expander) op de microfoon. Achtergrondgeluid tussen
// je woorden wordt verlaagd. Niet bij digitale modes (de engine slaat hem dan over).

export function DexpControls() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  const d: DexpConfig = { ...DEFAULT_DEXP, ...(state?.dexp ?? {}) };
  const [meter, setMeter] = useState<{ peakDbv: number | null; gateOpen: boolean; active: boolean } | null>(null);

  // De meter houdt de detector ~2 s actief, ook met DEXP uit, zodat je de drempel vooraf kunt zetten
  useEffect(() => {
    if (!connected) return;
    const t = window.setInterval(() => {
      engine
        .getDexpMeter()
        .then(setMeter)
        .catch(() => setMeter(null));
    }, 150);
    return () => window.clearInterval(t);
  }, [engine, connected]);

  const set = (p: Partial<DexpConfig>) => void engine.setDexp(p);
  const pct = (db: number) => Math.max(0, Math.min(100, ((db + 80) / 80) * 100));
  const level = meter?.active && meter.peakDbv != null ? meter.peakDbv : null;

  return (
    <div className="agc-custom dexp">
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" disabled={!connected} checked={d.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <b>{T("ruispoort aan")}</b>
        </label>
        <div className="dexp-meter" title={T("Microfoonniveau (groen = poort open, grijs = dicht). Gele streep = drempel.")}>
          <div className="bar" style={{ width: `${level != null ? pct(level) : 0}%`, background: meter?.gateOpen ? "#6bd66b" : "#5b6470" }} />
          <div className="thr" style={{ left: `${pct(d.thresholdDbv)}%` }} />
        </div>
        <span className="mono small">{level != null ? T("{0} dBV", level.toFixed(0)) : ""}</span>
        <span className={meter?.gateOpen ? "ok small" : "dim small"}>{meter?.active ? (meter.gateOpen ? T("open") : T("dicht")) : T("meter actief tijdens zenden of meeluisteren")}</span>
      </div>
      <Slider label={T("drempel")} min={-80} max={0} value={Math.round(d.thresholdDbv)} reset={-20} disabled={!connected} format={(v) => `${v} dBV`}
        title={T("Boven dit niveau gaat de poort open. Zet hem net boven je achtergrondgeluid. Dubbelklik = −20 dBV")} onChange={(v) => set({ thresholdDbv: v })} />
      <Slider label={T("verlaging")} min={0} max={30} value={Math.round(d.expansionDb)} reset={10} disabled={!connected} format={(v) => `${v} dB`}
        title={T("Hoeveel het geluid zakt als de poort dicht is. Dubbelklik = 10 dB")} onChange={(v) => set({ expansionDb: v })} />
      <Slider label={T("naloop")} min={10} max={2000} step={10} value={Math.round(d.holdMs)} reset={500} disabled={!connected} format={(v) => `${v} ms`}
        title={T("Hoe lang de poort open blijft na je laatste woord. Dubbelklik = 500 ms")} onChange={(v) => set({ holdMs: v })} />
      <Slider label={T("sluiten")} min={2} max={1000} step={2} value={Math.round(d.releaseMs)} reset={100} disabled={!connected} format={(v) => `${v} ms`}
        title={T("Hoe snel de poort dichtgaat. Dubbelklik = 100 ms")} onChange={(v) => set({ releaseMs: v })} />
      <Slider label={T("openen")} min={2} max={100} value={Math.round(d.attackMs)} reset={2} disabled={!connected} format={(v) => `${v} ms`}
        title={T("Hoe snel de poort opengaat. Dubbelklik = 2 ms")} onChange={(v) => set({ attackMs: v })} />
      <div className="row wrap">
        <label className="row" title={T("Kijkt een stukje vooruit zodat het begin van een woord niet wordt afgekapt (voegt die vertraging toe)")}>
          <input type="checkbox" disabled={!connected} checked={d.lookAheadEnabled} onChange={(e) => set({ lookAheadEnabled: e.target.checked })} />
          {T("vooruitkijken (")}{Math.round(d.lookAheadMs)} {T("ms)")}
        </label>
        <label className="row" title={T("De poort reageert alleen op spraakfrequenties (500–1500 Hz), niet op gebrom of sissen")}>
          <input type="checkbox" disabled={!connected} checked={d.sideChannelFilterEnabled} onChange={(e) => set({ sideChannelFilterEnabled: e.target.checked })} />
          {T("alleen op spraak reageren")}
        </label>
        <button className="ghost" disabled={!connected} onClick={() => void engine.setDexp({ ...DEFAULT_DEXP, enabled: d.enabled })}>
          {T("standaardwaarden")}
        </button>
      </div>
    </div>
  );
}

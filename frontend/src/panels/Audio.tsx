import { useEffect, useState } from "react";
import { LatencySection } from "./Latency";
import type { AudioDevices, AudioDevicesUpdate, CfcConfig, RxEq, RxLevelerConfig, TxEq } from "../engine/client";
import { RX_EQ_KEY } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";
// Audio-venster: apparaten, ontvangen (AF, leveler, RX-EQ) en zenden
// (mic-gain, TX-EQ, CFC). Alle schuiven met muiswiel, dubbelklik = 0.

const dB = (v: number) => `${v > 0 ? "+" : ""}${v} dB`;
const hz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);

export function AudioPanel() {
  return (
    <div className="panel-body audio">
      <h3>{T("Apparaten")}</h3>
      <Devices />
      <div className="audio-cols">
        <section>
          <h3>{T("Ontvangen")}</h3>
          <RxSection />
        </section>
        <section>
          <h3>{T("Zenden")}</h3>
          <TxSection />
        </section>
      </div>
      <h3>{T("Vertraging")}</h3>
      <LatencySection />
    </div>
  );
}

// ── Apparaten ─────────────────────────────────────────────────────────────

function Devices() {
  const engine = useEngine();
  const link = useSignal(engine.link);
  const [dev, setDev] = useState<AudioDevices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    engine
      .audioDevices()
      .then((d) => {
        setDev(d);
        setError(null);
      })
      .catch((e) => setError(String(e)));

  useEffect(() => {
    if (link === "online") load();
  }, [link]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!dev) return <p className="dim">{error ?? T("laden…")}</p>;
  if (!dev.supported) return <p className="dim">{T("Deze engine heeft geen eigen audio-uitgang (")}{dev.error ?? T("niet ondersteund")}).</p>;

  const asio = dev.backend === "asio";
  const apply = async (u: Partial<AudioDevicesUpdate>) => {
    setBusy(true);
    try {
      // Altijd beide apparaten meesturen: null betekent voor de engine "standaardapparaat".
      const next = await engine.setAudioDevices({
        inputDeviceId: dev.inputDeviceId,
        outputDeviceId: dev.outputDeviceId,
        ...u,
      });
      setDev(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      load();
    } finally {
      setBusy(false);
    }
  };

  const defaultName = (list: { name: string; isDefault: boolean }[]) => list.find((d) => d.isDefault)?.name;

  return (
    <div className="devices">
      {(dev.availableBackends?.length ?? 0) > 1 && (
        <label>
          <span className="slider-label">{T("systeem")}</span>
          <select value={dev.backend} disabled={busy} onChange={(e) => apply({ backend: e.target.value })}>
            {dev.availableBackends!.map((b) => (
              <option key={b} value={b}>
                {b === "system" ? T("Windows-audio (WASAPI)") : b.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      )}
      {asio ? (
        <>
          <label>
            <span className="slider-label">{T("ASIO-driver")}</span>
            <select value={dev.asioDriverId ?? ""} disabled={busy} onChange={(e) => apply({ backend: "asio", asioDriverId: e.target.value })}>
              <option value="">{T("— kies —")}</option>
              {dev.asioDrivers?.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="slider-label">{T("uitgang")}</span>
            <select value={dev.asioOutputChannel} disabled={busy} onChange={(e) => apply({ backend: "asio", asioOutputChannel: +e.target.value })}>
              {dev.asioOutputs?.map((c) => (
                <option key={c.index} value={c.index}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="slider-label">{T("ingang")}</span>
            <select value={dev.asioInputChannel} disabled={busy} onChange={(e) => apply({ backend: "asio", asioInputChannel: +e.target.value })}>
              {dev.asioInputs?.map((c) => (
                <option key={c.index} value={c.index}>{c.name}</option>
              ))}
            </select>
          </label>
          {dev.asioError && <span className="error">{dev.asioError}</span>}
        </>
      ) : (
        <>
          <label>
            <span className="slider-label">{T("luidspreker")}</span>
            <select value={dev.outputDeviceId ?? ""} disabled={busy} onChange={(e) => apply({ outputDeviceId: e.target.value || null })}>
              <option value="">{T("Standaard")}{defaultName(dev.outputs) ? ` (${defaultName(dev.outputs)})` : ""}</option>
              {dev.outputs.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="slider-label">{T("microfoon")}</span>
            <select value={dev.inputDeviceId ?? ""} disabled={busy} onChange={(e) => apply({ inputDeviceId: e.target.value || null })}>
              <option value="">{T("Standaard")}{defaultName(dev.inputs) ? ` (${defaultName(dev.inputs)})` : ""}</option>
              {dev.inputs.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          {(dev.inputChannels ?? 0) > 1 && (
            <label>
              <span className="slider-label">{T("mic-kanaal")}</span>
              <select value={dev.inputChannel ?? -1} disabled={busy} onChange={(e) => apply({ inputChannel: +e.target.value })}>
                <option value={-1}>{T("alle kanalen gemengd")}</option>
                {Array.from({ length: dev.inputChannels! }, (_, i) => (
                  <option key={i} value={i}>{T("kanaal")}{" "}{i + 1}</option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
      <button className="ghost" onClick={load} title={T("Apparaten opnieuw opvragen (bijv. na het aansluiten van een headset)")}>
        {T("vernieuw")}
      </button>
      {(error || dev.error) && <div className="error">{error ?? dev.error}</div>}
    </div>
  );
}

// ── Ontvangen ─────────────────────────────────────────────────────────────

function RxSection() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const link = useSignal(engine.link);
  const [eq, setEq] = useState<RxEq | null>(null);
  const [eqMissing, setEqMissing] = useState(false);

  useEffect(() => {
    if (link !== "online") return;
    engine
      .getRxEq()
      .then((e) => {
        setEq(e);
        setEqMissing(false);
      })
      .catch(() => setEqMissing(true));
  }, [engine, link]);

  const updateEq = (patch: Partial<RxEq>) => {
    if (!eq) return;
    const next = { ...eq, ...patch };
    setEq(next);
    localStorage.setItem(RX_EQ_KEY, JSON.stringify(next)); // engine vergeet het bij herstart
    engine.setRxEq(next);
  };

  return (
    <div className="col">
      <Slider label={T("AF")} min={-20} max={50} value={state?.rxAfGainDb ?? 0} reset={0} warnAbove={30} format={dB}
        onChange={(v) => engine.setAfGain(v)} />
      <LevelerSettings />
      <div className="row">
        <strong className="dim">{T("Equalizer")}</strong>
        {eq && (
          <button className={eq.enabled ? "on" : ""} onClick={() => updateEq({ enabled: !eq.enabled })}>
            {eq.enabled ? T("aan") : T("uit")}
          </button>
        )}
        {eq && (
          <button className="ghost" onClick={() => updateEq({ preampDb: 0, lowDb: 0, midDb: 0, highDb: 0 })}>{T("vlak")}</button>
        )}
      </div>
      {eqMissing && <p className="dim small">{T("De RX-EQ vraagt engine-patch 07; draai install.ps1 opnieuw.")}</p>}
      {eq && (
        <div className="eq-bands">
          {(
            [
              ["preamp", "preampDb"],
              ["laag", "lowDb"],
              ["midden", "midDb"],
              ["hoog", "highDb"],
            ] as const
          ).map(([label, key]) => (
            <Slider key={key} vertical label={label} min={-12} max={12} value={eq[key]} reset={0} disabled={!eq.enabled}
              format={dB} onChange={(v) => updateEq({ [key]: v })} />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Zenden ────────────────────────────────────────────────────────────────

function TxSection() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const link = useSignal(engine.link);
  const [eq, setEq] = useState<TxEq | null>(null);

  useEffect(() => {
    if (link === "online") engine.getTxEq().then(setEq).catch(() => setEq(null));
  }, [engine, link]);

  const updateEq = (patch: Partial<TxEq>) => {
    if (!eq) return;
    const next = { ...eq, ...patch };
    setEq(next);
    engine.setTxEq(next);
  };
  const setBand = (i: number, v: number) => {
    if (!eq) return;
    const gains = eq.gainsDb.slice();
    gains[i] = v;
    updateEq({ gainsDb: gains });
  };

  const cfc: CfcConfig | null | undefined = state?.cfc;

  return (
    <div className="col">
      <Slider label={T("mic")} min={-40} max={40} value={state?.micGainDb ?? 0} reset={0} format={dB}
        title={T("Microfoonversterking. Muiswiel = 1 dB, dubbelklik = 0 dB")} onChange={(v) => engine.setMicGain(v)} />
      <div className="row">
        {cfc && (
          <button className={cfc.enabled ? "on" : ""} onClick={() => engine.setCfc({ ...cfc, enabled: !cfc.enabled })}
            title={T("CFC: 10-bands compressor; maakt je stem voller en gelijkmatiger")}>
            {T("CFC")}
          </button>
        )}
        <strong className="dim">{T("Equalizer")}</strong>
        {eq && (
          <button className={eq.enabled ? "on" : ""} onClick={() => updateEq({ enabled: !eq.enabled })}>
            {eq.enabled ? T("aan") : T("uit")}
          </button>
        )}
        {eq && (
          <button className="ghost" onClick={() => updateEq({ preampDb: 0, gainsDb: eq.gainsDb.map(() => 0) })}>{T("vlak")}</button>
        )}
      </div>
      {eq && (
        <div className="eq-bands">
          <Slider vertical label={T("pre")} min={-24} max={24} value={Math.round(eq.preampDb)} reset={0} disabled={!eq.enabled}
            format={dB} onChange={(v) => updateEq({ preampDb: v })} />
          {eq.frequenciesHz.map((f, i) => (
            <Slider key={i} vertical label={hz(f)} min={-24} max={24} value={Math.round(eq.gainsDb[i])} reset={0}
              disabled={!eq.enabled} format={(v) => `${v > 0 ? "+" : ""}${v}`} onChange={(v) => setBand(i, v)} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Leveler: Auto (engine) of Instelbaar met één knop "rust" (en desgewenst alle tijden apart). */
const LEVELER_DEFAULT: RxLevelerConfig = { mode: "Auto", targetRmsDb: -18, maxBoostDb: 24, attackMs: 400, releaseMs: 150, hangMs: 600 };
/** rust 0…10: 0 = zoals Auto (snel, tot +24 dB), 10 = heel rustig (max. +8 dB, 2 s om terug te komen). */
const fromRust = (r: number, target = -18): RxLevelerConfig => ({
  mode: "Custom",
  targetRmsDb: target,
  maxBoostDb: Math.round(24 - 1.6 * r),
  attackMs: Math.round(400 + 160 * r),
  releaseMs: 150,
  hangMs: Math.round(600 + 140 * r),
});
const toRust = (c: RxLevelerConfig): number | null => {
  for (let r = 0; r <= 10; r++) {
    const f = fromRust(r, c.targetRmsDb);
    if (f.maxBoostDb === c.maxBoostDb && f.attackMs === c.attackMs && f.hangMs === c.hangMs && f.releaseMs === c.releaseMs) return r;
  }
  return null;
};

function LevelerSettings() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const on = !!state?.rxLevelerEnabled;
  const cfg: RxLevelerConfig = { ...LEVELER_DEFAULT, ...(state?.rxLeveler ?? {}) };
  const auto = cfg.mode === "Auto";
  const rust = toRust(cfg);
  const [details, setDetails] = useState(false);
  const set = (c: RxLevelerConfig) => void engine.setRxLevelerConfig(on, c).catch(() => {});
  const num = (k: keyof RxLevelerConfig, v: number) => set({ ...cfg, mode: "Custom", [k]: v });
  return (
    <div className="col leveler">
      <div className="row wrap">
        <button className={on ? "on" : ""} onClick={() => engine.setRxLeveler(!on)} title={T("Maakt zacht geluid luider (tot de max. ophoging), met limiter")}>
          {T("Leveler")}
        </button>
        <button className={auto ? "on" : "ghost"} onClick={() => set(LEVELER_DEFAULT)}
          title={T("Instelling van de engine: tot +24 dB en komt snel terug na een signaal (kan pompen)")}>
          {T("Auto")}
        </button>
        <button className={!auto ? "on" : "ghost"} onClick={() => auto && set(fromRust(7))} title={T("Zelf instellen met de knop rust")}>
          {T("Instelbaar")}
        </button>
      </div>
      {!auto && (
        <>
          <Slider label={T("rust")} min={0} max={10} step={1} value={rust ?? 7} reset={7}
            format={(v) => (rust === null ? "eigen" : v === 0 ? "0 (snel)" : v === 10 ? "10 (rustigst)" : String(v))}
            title={T("Hoger = rustiger: minder ophoging en na een signaal langzamer terug, dus geen ruis die opspringt. Lager = sneller en luider.")}
            onChange={(v) => set(fromRust(v, cfg.targetRmsDb))} />
          <div className="dim small">
            {T("nu: max. +")}{cfg.maxBoostDb} {T("dB · omhoog in")}{" "}{cfg.attackMs} {T("ms · vasthouden")}{" "}{cfg.hangMs} ms{" "}
            <button className="ghost" onClick={() => setDetails(!details)}>{details ? T("minder") : T("details…")}</button>
          </div>
          {details && (
            <>
              <Slider label={T("max. ophoging")} min={0} max={24} step={1} value={cfg.maxBoostDb} reset={12} format={dB} onChange={(v) => num("maxBoostDb", v)} />
              <Slider label={T("doelniveau")} min={-30} max={-6} step={1} value={cfg.targetRmsDb} reset={-18} format={dB} onChange={(v) => num("targetRmsDb", v)} />
              <Slider label={T("omhoog in")} min={20} max={2000} step={10} value={cfg.attackMs} reset={1500} format={(v) => `${v} ms`} onChange={(v) => num("attackMs", v)} />
              <Slider label={T("omlaag in")} min={20} max={5000} step={10} value={cfg.releaseMs} reset={150} format={(v) => `${v} ms`} onChange={(v) => num("releaseMs", v)} />
              <Slider label={T("vasthouden")} min={0} max={2000} step={10} value={cfg.hangMs} reset={1500} format={(v) => `${v} ms`} onChange={(v) => num("hangMs", v)} />
              <p className="dim small">
                {T("\"omhoog in\": hoe snel het geluid na een signaal weer wordt opgetild (langzamer = minder pompen). \"vasthouden\": hoe lang de stand blijft staan in spraakpauzes. \"omlaag in\": hoe snel hij terugregelt als er een sterk signaal komt.")}
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}

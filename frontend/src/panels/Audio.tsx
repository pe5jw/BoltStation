import { useEffect, useState } from "react";
import type { AudioDevices, AudioDevicesUpdate, CfcConfig, RxEq, TxEq } from "../engine/client";
import { RX_EQ_KEY } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";

// Audio-venster: apparaten, ontvangen (AF, leveler, RX-EQ) en zenden
// (mic-gain, TX-EQ, CFC). Alle schuiven met muiswiel, dubbelklik = 0.

const dB = (v: number) => `${v > 0 ? "+" : ""}${v} dB`;
const hz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);

export function AudioPanel() {
  return (
    <div className="panel-body audio">
      <h3>Apparaten</h3>
      <Devices />
      <div className="audio-cols">
        <section>
          <h3>Ontvangen</h3>
          <RxSection />
        </section>
        <section>
          <h3>Zenden</h3>
          <TxSection />
        </section>
      </div>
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

  if (!dev) return <p className="dim">{error ?? "laden…"}</p>;
  if (!dev.supported) return <p className="dim">Deze engine heeft geen eigen audio-uitgang ({dev.error ?? "niet ondersteund"}).</p>;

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
          <span className="slider-label">systeem</span>
          <select value={dev.backend} disabled={busy} onChange={(e) => apply({ backend: e.target.value })}>
            {dev.availableBackends!.map((b) => (
              <option key={b} value={b}>
                {b === "system" ? "Windows-audio (WASAPI)" : b.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      )}
      {asio ? (
        <>
          <label>
            <span className="slider-label">ASIO-driver</span>
            <select value={dev.asioDriverId ?? ""} disabled={busy} onChange={(e) => apply({ backend: "asio", asioDriverId: e.target.value })}>
              <option value="">— kies —</option>
              {dev.asioDrivers?.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="slider-label">uitgang</span>
            <select value={dev.asioOutputChannel} disabled={busy} onChange={(e) => apply({ backend: "asio", asioOutputChannel: +e.target.value })}>
              {dev.asioOutputs?.map((c) => (
                <option key={c.index} value={c.index}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="slider-label">ingang</span>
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
            <span className="slider-label">luidspreker</span>
            <select value={dev.outputDeviceId ?? ""} disabled={busy} onChange={(e) => apply({ outputDeviceId: e.target.value || null })}>
              <option value="">Standaard{defaultName(dev.outputs) ? ` (${defaultName(dev.outputs)})` : ""}</option>
              {dev.outputs.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="slider-label">microfoon</span>
            <select value={dev.inputDeviceId ?? ""} disabled={busy} onChange={(e) => apply({ inputDeviceId: e.target.value || null })}>
              <option value="">Standaard{defaultName(dev.inputs) ? ` (${defaultName(dev.inputs)})` : ""}</option>
              {dev.inputs.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          {(dev.inputChannels ?? 0) > 1 && (
            <label>
              <span className="slider-label">mic-kanaal</span>
              <select value={dev.inputChannel ?? -1} disabled={busy} onChange={(e) => apply({ inputChannel: +e.target.value })}>
                <option value={-1}>alle kanalen gemengd</option>
                {Array.from({ length: dev.inputChannels! }, (_, i) => (
                  <option key={i} value={i}>kanaal {i + 1}</option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
      <button className="ghost" onClick={load} title="Apparaten opnieuw opvragen (bijv. na het aansluiten van een headset)">
        vernieuw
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
      <Slider label="AF" min={-20} max={50} value={state?.rxAfGainDb ?? 0} reset={0} warnAbove={30} format={dB}
        onChange={(v) => engine.setAfGain(v)} />
      <div className="row">
        <button className={state?.rxLevelerEnabled ? "on" : ""} onClick={() => engine.setRxLeveler(!state?.rxLevelerEnabled)}
          title="Maakt zacht geluid tot +24 dB luider, met limiter">
          Leveler
        </button>
      </div>
      <div className="row">
        <strong className="dim">Equalizer</strong>
        {eq && (
          <button className={eq.enabled ? "on" : ""} onClick={() => updateEq({ enabled: !eq.enabled })}>
            {eq.enabled ? "aan" : "uit"}
          </button>
        )}
        {eq && (
          <button className="ghost" onClick={() => updateEq({ preampDb: 0, lowDb: 0, midDb: 0, highDb: 0 })}>vlak</button>
        )}
      </div>
      {eqMissing && <p className="dim small">De RX-EQ vraagt engine-patch 07; draai install.ps1 opnieuw.</p>}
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
      <Slider label="mic" min={-40} max={40} value={state?.micGainDb ?? 0} reset={0} format={dB}
        title="Microfoonversterking. Muiswiel = 1 dB, dubbelklik = 0 dB" onChange={(v) => engine.setMicGain(v)} />
      <div className="row">
        {cfc && (
          <button className={cfc.enabled ? "on" : ""} onClick={() => engine.setCfc({ ...cfc, enabled: !cfc.enabled })}
            title="CFC: 10-bands compressor; maakt je stem voller en gelijkmatiger">
            CFC
          </button>
        )}
        <strong className="dim">Equalizer</strong>
        {eq && (
          <button className={eq.enabled ? "on" : ""} onClick={() => updateEq({ enabled: !eq.enabled })}>
            {eq.enabled ? "aan" : "uit"}
          </button>
        )}
        {eq && (
          <button className="ghost" onClick={() => updateEq({ preampDb: 0, gainsDb: eq.gainsDb.map(() => 0) })}>vlak</button>
        )}
      </div>
      {eq && (
        <div className="eq-bands">
          <Slider vertical label="pre" min={-24} max={24} value={Math.round(eq.preampDb)} reset={0} disabled={!eq.enabled}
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

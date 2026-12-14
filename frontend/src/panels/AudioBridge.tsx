import { useEffect, useState } from "react";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";
// Extra audio in/uit (bijv. VB-Cable) voor andere programma's: WSJT-X, JTDX, fldigi, MMTTY, …

interface Cfg {
  outEnabled: boolean;
  outDevice: string;
  outGainDb: number;
  inEnabled: boolean;
  inDevice: string;
  inThresholdDb: number;
  inGainDb: number;
}
interface Status {
  connected: boolean;
  outRunning: boolean;
  inRunning: boolean;
  outLevel: number;
  inLevel: number;
  inActive: boolean;
  error: string | null;
}

const isTauri = () => "__TAURI_INTERNALS__" in window;
const inv = async <T,>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);
const db = (v: number) => (v > 1e-5 ? 20 * Math.log10(v) : -100);

export function AudioBridge() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [devs, setDevs] = useState<{ inputs: string[]; outputs: string[] }>({ inputs: [], outputs: [] });
  const [st, setSt] = useState<Status | null>(null);
  const [lv, setLv] = useState({ o: -100, i: -100 });
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!isTauri()) return;
    void inv<Cfg>("bridge_get").then(setCfg);
    void inv<{ inputs: string[]; outputs: string[] }>("bridge_devices").then(setDevs);
    const t = window.setInterval(() => {
      void inv<Status>("bridge_status").then((s) => {
        setSt(s);
        setLv((p) => ({ o: Math.max(db(s.outLevel), p.o - 3), i: Math.max(db(s.inLevel), p.i - 3) }));
      });
    }, 150);
    return () => window.clearInterval(t);
  }, []);

  if (!isTauri()) return <p className="dim small">{T("Alleen in de BoltStation-app.")}</p>;
  if (!cfg) return <p className="dim small">{T("laden…")}</p>;

  const save = (patch: Partial<Cfg>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    inv("bridge_set", { config: next })
      .then(() => setMsg(""))
      .catch((e) => setMsg(String(e)));
  };
  const sameCable =
    cfg.outEnabled && cfg.inEnabled && cfg.outDevice && cfg.inDevice && cfg.outDevice.replace(/input/i, "").trim() === cfg.inDevice.replace(/output/i, "").trim();
  const meter = (v: number, warn?: boolean) => (
    <div className="lvl">
      <div style={{ width: `${Math.max(0, Math.min(100, ((v + 60) / 60) * 100))}%`, background: warn ? "#ff6b4a" : undefined }} />
    </div>
  );

  return (
    <div className="agc-custom bridge">
      <p className="dim small">
        {T("Voor andere programma's (WSJT-X, JTDX, fldigi, MMTTY…) via een virtuele geluidskabel zoals VB-Cable. Je gewone luidspreker en microfoon blijven gewoon werken.")}
      </p>
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={cfg.outEnabled} onChange={(e) => save({ outEnabled: e.target.checked && !!cfg.outDevice })} disabled={!cfg.outDevice} />
          <b>{T("extra uit")}</b>
        </label>
        <select value={cfg.outDevice} onChange={(e) => save({ outDevice: e.target.value, outEnabled: cfg.outEnabled && !!e.target.value })}>
          <option value="">{T("kies een uitvoer… (bv. CABLE Input)")}</option>
          {devs.outputs.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        {meter(lv.o)}
      </div>
      <Slider label={T("niveau")} min={-30} max={20} value={cfg.outGainDb} reset={0} format={(v) => `${v} dB`} disabled={!cfg.outEnabled}
        title={T("Niveau naar het andere programma. Dubbelklik = 0 dB")} onChange={(v) => save({ outGainDb: v })} />
      <p className="dim small">{T("De ontvangen audio gaat ook naar dit apparaat. Kies in het andere programma de bijbehorende invoer (bv. CABLE Output).")}</p>

      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={cfg.inEnabled} onChange={(e) => save({ inEnabled: e.target.checked && !!cfg.inDevice })} disabled={!cfg.inDevice} />
          <b>{T("extra in")}</b>
        </label>
        <select value={cfg.inDevice} onChange={(e) => save({ inDevice: e.target.value, inEnabled: cfg.inEnabled && !!e.target.value })}>
          <option value="">{T("kies een invoer… (bv. CABLE-B Output)")}</option>
          {devs.inputs.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        {meter(lv.i, lv.i > -1)}
        <span className={st?.inActive ? "warn small" : "dim small"}>{st?.inActive ? T("● naar zender") : ""}</span>
      </div>
      <Slider label={T("niveau")} min={-30} max={20} value={cfg.inGainDb} reset={0} format={(v) => `${v} dB`} disabled={!cfg.inEnabled}
        title={T("Niveau van het andere programma naar de zender. Houd de ALC laag. Dubbelklik = 0 dB")} onChange={(v) => save({ inGainDb: v })} />
      <Slider label={T("drempel")} min={-80} max={-20} value={cfg.inThresholdDb} reset={-50} format={(v) => `${v} dB`} disabled={!cfg.inEnabled}
        title={T("Alleen geluid boven dit niveau gaat naar de zender. Dubbelklik = −50 dB")} onChange={(v) => save({ inThresholdDb: v })} />
      <p className="dim small">
        {T("Audio van dit apparaat gaat alleen naar de zender als de zender aan staat (het andere programma doet dat via CAT of TCI in Koppelingen) én er geluid op staat. Kies in het andere programma de bijbehorende uitvoer (bv. CABLE-B Input).")}
      </p>
      {sameCable && (
        <p className="warn small">{T("Let op: extra uit en extra in lijken dezelfde kabel te zijn. Gebruik voor in en uit elk een eigen kabel (bv. VB-Cable A en B).")}</p>
      )}
      <div className="row wrap small">
        {(cfg.outEnabled || cfg.inEnabled) && <span className={st?.connected ? "ok" : "dim"}>{st?.connected ? T("verbonden met de engine") : T("verbinden…")}</span>}
        {st?.error && <span className="error">{st.error}</span>}
        {msg && <span className="error">{msg}</span>}
        <button className="ghost" onClick={() => void inv<{ inputs: string[]; outputs: string[] }>("bridge_devices").then(setDevs)}>
          {T("apparaten vernieuwen")}
        </button>
      </div>
    </div>
  );
}

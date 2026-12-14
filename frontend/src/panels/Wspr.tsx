import { useEffect, useRef, useState } from "react";
import { clockOffsetMs, clockState, fmtOffset, nowMs, ntpSettings, syncNow } from "../engine/clock";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { StationHint } from "./Station";
import { txPlaying } from "../engine/txaudio";
import { setWsprStation, wsprTx, wsprTxForceNext, wsprTxStart, wsprTxStop } from "../engine/wsprtx";
import {
  distBearing,
  loadWsprTx,
  parseWsprMessage,
  saveWsprTx,
  WSPR_DIALS,
  WSPR_POWERS,
  wsprEnable,
  wsprSlots,
  wsprStatus,
  type WsprSlot,
  type WsprStatus,
  type WsprTxSettings,
  wsprValidate,
} from "../engine/wspr";
import { pickCall } from "./Digital";
import { filterEdges } from "./Trx";

import { T } from "../i18n";
// WSPR: ontvangen via de decoder van de engine (alles lokaal, er wordt niets
// naar WSPRnet gestuurd) en zelf WSPR zenden op de even minuut.

interface Row {
  key: string;
  t: number;
  call: string;
  grid: string;
  dbm: number | null;
  snr: number;
  dt: number;
  hz: number;
  drift: number;
  km?: number;
  deg?: number;
}

const RX_KEY = "boltstation.wsprRx";
const utc = (ms: number) => new Date(ms).toISOString().slice(11, 16);

export function WsprPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const playing = useSignal(txPlaying);
  const ntp = useSignal(ntpSettings);
  const clock = useSignal(clockState);
  const [syncing, setSyncing] = useState(false);
  const connected = state?.status === "Connected";
  const usbish = state?.mode === "USB" || state?.mode === "DIGU";

  const [rxOn, setRxOn] = useState<boolean>(() => localStorage.getItem(RX_KEY) !== "0");
  const [deep, setDeep] = useState(false);
  const [status, setStatus] = useState<WsprStatus | null>(null);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [lastSlot, setLastSlot] = useState<WsprSlot | null>(null);
  const seq = useRef(0);

  const [tx, setTx] = useState<WsprTxSettings>(loadWsprTx());
  // call en locator komen uit Instellingen → Station (WSPR zendt 4 tekens locator)
  const st = useStation();
  const txEff: WsprTxSettings = { ...tx, call: st.callsign, grid: st.grid.slice(0, 4).toUpperCase() };
  const txRef = useRef(txEff);
  txRef.current = txEff;
  setWsprStation(st.callsign, st.grid);
  const wtx = useSignal(wsprTx);
  const txOn = wtx.on;
  const nextTx = wtx.next;
  const txCount = wtx.count;
  const txNote = wtx.note;
  const [now, setNow] = useState(nowMs());

  const updTx = (p: Partial<WsprTxSettings>) => {
    const n = { ...txRef.current, ...p };
    setTx(n);
    saveWsprTx(n);
  };

  useEffect(() => {
    const t = window.setInterval(() => setNow(nowMs()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Decoder aan/uit + verlengen (de engine laat hem na 90 s zonder verlenging vallen)
  useEffect(() => {
    localStorage.setItem(RX_KEY, rxOn ? "1" : "0");
    if (!connected) return;
    let alive = true;
    const lease = () =>
      wsprEnable(engine, rxOn, deep, clockOffsetMs())
        .then((s) => {
          if (!alive) return;
          setStatus(s);
          setErr("");
        })
        .catch((e) => alive && setErr(String((e as Error).message ?? e)));
    void lease();
    const t = rxOn ? window.setInterval(lease, 45_000) : 0;
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [engine, connected, rxOn, deep, ntp.enabled, clock?.offsetMs]);

  // Resultaten ophalen
  useEffect(() => {
    if (!connected || !rxOn) return;
    let alive = true;
    const poll = async () => {
      try {
        const st = await wsprStatus(engine);
        if (!alive) return;
        setStatus(st);
        if (seq.current === 0 && st.lastSeq > 0) seq.current = Math.max(0, st.lastSeq - 30);
        // engine herstart: de volgnummers beginnen opnieuw
        if (st.lastSeq < seq.current) seq.current = Math.max(0, st.lastSeq - 30);
        const { lastSeq, slots } = await wsprSlots(engine, seq.current);
        if (!alive) return;
        seq.current = Math.max(seq.current, lastSeq, ...slots.map((s) => s.seq));
        if (slots.length === 0) return;
        setLastSlot(slots[slots.length - 1]);
        const my = txRef.current.grid;
        const add: Row[] = [];
        for (const sl of slots)
          for (const sp of sl.spots ?? []) {
            const m = parseWsprMessage(sp.message);
            const db = m.grid && my ? distBearing(my, m.grid) : null;
            add.push({
              key: `${sl.seq}-${sp.message}-${sp.frequencyHz}`,
              t: sl.slotStartUnixMs,
              call: m.call,
              grid: m.grid,
              dbm: m.dbm,
              snr: sp.snrDb,
              dt: sp.dtSec,
              hz: sp.frequencyHz,
              drift: sp.driftHz,
              km: db?.km,
              deg: db?.deg,
            });
          }
        if (add.length) setRows((r) => [...add, ...r].sort((a, b) => b.t - a.t || b.snr - a.snr).slice(0, 500));
      } catch (e) {
        if (alive) setErr(String((e as Error).message ?? e));
      }
    };
    void poll();
    const t = window.setInterval(poll, 5000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [engine, connected, rxOn]);

  const stopTx = () => wsprTxStop();

  const txErr = st.callsign && st.grid ? wsprValidate(txEff.call, txEff.grid, tx.dbm) : T("Vul je roepnaam en locator in bij Instellingen → Station.");
  const dial = state ? WSPR_DIALS.find((d) => Math.abs(d.hz - state.vfoHz) < 3000) : undefined;
  const filtOk = state ? state.filterLowHz <= 1400 && state.filterHighHz >= 1600 : true;
  const rx0 = status?.receivers?.find((r) => r.receiver === 0);
  const txNow = playing?.label.startsWith("WSPR");
  const txLeft = txNow && playing ? Math.max(0, Math.round((playing.startedMs + playing.durationMs - Date.now()) / 1000)) : 0;

  return (
    <div className="panel-body wspr">
      <div className="row wrap">
        <span className="on-label">{T("WSPR")}</span>
        <span className="dim small">{T("ontvangen en zenden; alles lokaal, er gaat niets naar WSPRnet")}</span>
      </div>
      <div className="row wrap small">
        <span className="dim">{T("klok")}</span>
        {!ntp.enabled ? (
          <span className="dim">{T("pc-klok zonder controle (moet op ±1 s goed staan) · NTP aanzetten: Instellingen → Koppelingen")}</span>
        ) : clock && !clock.error ? (
          <span className={Math.abs(clock.offsetMs) > 1000 ? "warn" : "ok"}>
            {fmtOffset(clock.offsetMs)} t.o.v. {ntp.server}{T(", gecorrigeerd · gemeten")}{" "}{utc(clock.atMs)} {T("UTC")}
          </span>
        ) : (
          <span className="warn">{T("NTP:")}{" "}{clock?.error ?? T("nog niet gemeten")}</span>
        )}
        {ntp.enabled && (
          <button
            className="ghost"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              await syncNow();
              setSyncing(false);
            }}
          >
            {syncing ? T("meten…") : T("nu meten")}
          </button>
        )}
      </div>

      {status && !status.available && <div className="warn">{T("De WSPR-decoder ontbreekt in deze engine-installatie.")}</div>}
      {err && <div className="warn">{err}</div>}

      {connected && state && !usbish && (
        <div className="row warn-row">
          <span className="warn">{T("WSPR werkt in DIGU (de radio staat op")}{" "}{state.mode}).</span>
          <button onClick={() => engine.setMode("DIGU")}>{T("naar DIGU")}</button>
        </div>
      )}
      {connected && state && state.mode === "USB" && (
        <div className="row warn-row">
          <span className="warn">{T("Ontvangen gaat in USB, maar zenden mag volgens het bandplan alleen in DIGU.")}</span>
          <button onClick={() => engine.setMode("DIGU")}>{T("naar DIGU")}</button>
        </div>
      )}
      {connected && state && dial?.band === "60" && (
        <div className="warn small">{T("60 m: WSPR-zenden valt niet binnen het bandplan van de engine (IARU Regio 1); ontvangen kan wel.")}</div>
      )}
      {connected && state && usbish && !filtOk && (
        <div className="row warn-row">
          <span className="warn">{T("Het filter dekt 1400–1600 Hz niet af.")}</span>
          <button onClick={() => engine.setFilter(...filterEdges(state.mode, 3000, 600, "wspr"))}>{T("filter 3 kHz")}</button>
        </div>
      )}

      <div className="row wrap">
        <span className="dim">{T("band")}</span>
        {WSPR_DIALS.map((d) => (
          <button
            key={d.band}
            className={dial?.band === d.band ? "on" : "ghost"}
            disabled={!connected || !!txNow}
            onClick={() => {
              engine.setVfo(d.hz);
              if (state?.mode !== "DIGU") engine.setMode("DIGU");
            }}
          >
            {d.band}
          </button>
        ))}
        {state && !dial && <span className="dim small">{T("niet op een WSPR-frequentie")}</span>}
      </div>

      <fieldset className="box">
        <legend>{T("Ontvangen")}</legend>
        <div className="row wrap">
          <label className="row">
            <input type="checkbox" checked={rxOn} onChange={(e) => setRxOn(e.target.checked)} /> {T("decoder aan")}
          </label>
          <label className="row">
            <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} /> {T("diep zoeken (trager)")}
          </label>
          <span className="dim small">
            {!rxOn
              ? T("uit")
              : rx0 && !rx0.usable
                ? T("wacht: {0}", rx0.reason ?? T("ontvanger niet bruikbaar"))
                : rx0?.capturingSlotStartUnixMs
                  ? T("luistert naar periode {0} UTC", utc(rx0.capturingSlotStartUnixMs))
                  : T("wacht op de volgende even minuut")}
            {lastSlot &&
              T(" · laatste {0}: {1}", utc(lastSlot.slotStartUnixMs), lastSlot.outcome === "decoded" ? `${lastSlot.spots.length} stations` : `overgeslagen (${skipText(lastSlot.skipReason)})`)}
          </span>
          <button className="ghost" onClick={() => setRows([])}>
            {T("lijst leeg")}
          </button>
        </div>
        <div className="wspr-list">
          <table className="log-table">
            <thead>
              <tr>
                <th>{T("UTC")}</th>
                <th>{T("call")}</th>
                <th>{T("loc")}</th>
                <th>dBm</th>
                <th>{T("SNR")}</th>
                <th>{T("dt")}</th>
                <th>{T("frequentie")}</th>
                <th>{T("drift")}</th>
                <th>{T("km")}</th>
                <th>{T("richting")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} onDoubleClick={() => r.call && pickCall(r.call)} title={T("dubbelklik: call naar het log")}>
                  <td>{utc(r.t)}</td>
                  <td className="strong">{r.call}</td>
                  <td>{r.grid}</td>
                  <td>{r.dbm ?? ""}</td>
                  <td>{r.snr.toFixed(0)}</td>
                  <td>{r.dt.toFixed(1)}</td>
                  <td>{(r.hz / 1e6).toFixed(6)}</td>
                  <td>{r.drift}</td>
                  <td>{r.km ?? ""}</td>
                  <td>{r.deg !== undefined ? `${r.deg}°` : ""}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="dim">
                    {T("nog niets gehoord — een periode duurt 2 minuten")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </fieldset>

      <fieldset className="box">
        <legend>{T("Zenden")}</legend>
        <div className="row wrap">
          <StationHint need="call+grid" />
          <label className="row">
            <span className="dim">{T("vermogen")}</span>
            <select value={tx.dbm} onChange={(e) => updTx({ dbm: Number(e.target.value) })}>
              {WSPR_POWERS.map((p) => (
                <option key={p} value={p}>
                  {p} {T("dBm (")}{fmtW(p)})
                </option>
              ))}
            </select>
          </label>
          <label className="row">
            <span className="dim">{T("toon")}</span>
            <input
              className="num"
              style={{ width: "4.5em" }}
              value={tx.audioHz}
              onChange={(e) => updTx({ audioHz: Math.min(1590, Math.max(1410, Number(e.target.value.replace(/\D/g, "")) || 1500)) })}
            />
            <span className="dim">Hz</span>
          </label>
          <label className="row">
            <span className="dim">{T("zenden")}</span>
            <select value={tx.percent} onChange={(e) => updTx({ percent: Number(e.target.value) })}>
              {[10, 20, 25, 33, 50, 100].map((p) => (
                <option key={p} value={p}>
                  {p}{T("% van de periodes")}
                </option>
              ))}
            </select>
          </label>
        </div>
        {txErr && <div className="warn small">{txErr}</div>}
        {state && dial && (
          <div className="dim small">
            {T("zendfrequentie")}{" "}{((state.vfoHz + tx.audioHz) / 1e6).toFixed(6)} {T("MHz (WSPR-venster")}{" "}{((dial.hz + 1400) / 1e6).toFixed(6)}–
            {((dial.hz + 1600) / 1e6).toFixed(6)}{T(") · het vermogen is wat je meldt; stel het zendvermogen zelf in met drive")}
          </div>
        )}
        <div className="row wrap" style={{ marginTop: "0.4em" }}>
          {!txOn ? (
            <button
              disabled={!connected || !!txErr || !usbish}
              onClick={() => {
                if (state?.mode !== "DIGU") void engine.setMode("DIGU");
                wsprTxStart(engine);
              }}
            >
              {T("zenden aan")}
            </button>
          ) : (
            <button className="on" onClick={stopTx}>
              {T("zenden uit")}
            </button>
          )}
          {txNow ? (
            <span className="warn">{T("zendt nu · nog")}{" "}{txLeft} s</span>
          ) : nextTx ? (
            <span className="dim">
              {T("volgende periode")}{" "}{utc(nextTx.at - 1000)} {T("UTC over")}{" "}{Math.max(0, Math.round((nextTx.at - now) / 1000))} s:{" "}
              {nextTx.tx ? T("zenden") : T("luisteren")}
            </span>
          ) : null}
          {txOn && nextTx && !nextTx.tx && !txNow && (
            <button className="ghost" onClick={wsprTxForceNext} title={T("De volgende periode zeker zenden, los van het percentage (om te testen)")}>
              {T("volgende periode zenden")}
            </button>
          )}
          {txCount > 0 && <span className="dim small">{txCount}{T("× gezonden")}</span>}
        </div>
        {txNote && <div className={txNote.includes(": gezonden") ? "ok small" : "warn small"}>{txNote}</div>}
        {txOn && <div className="dim small">{T("Zenden loopt door als je een ander tabblad kiest, zolang het Decoder-venster open is.")}</div>}
        <div>
        </div>
      </fieldset>
    </div>
  );
}

const NOMINAL: Record<number, string> = {
  0: "1 mW", 3: "2 mW", 7: "5 mW", 10: "10 mW", 13: "20 mW", 17: "50 mW", 20: "100 mW", 23: "200 mW", 27: "500 mW",
  30: "1 W", 33: "2 W", 37: "5 W", 40: "10 W", 43: "20 W", 47: "50 W", 50: "100 W", 53: "200 W", 57: "500 W", 60: "1 kW",
};
const fmtW = (dbm: number) => NOMINAL[dbm] ?? `${dbm} dBm`;

function skipText(r?: string | null) {
  switch (r) {
    case "tx":
      return T("zelf aan het zenden");
    case "retuned":
      return T("frequentie gewijzigd");
    case "mode":
      return T("verkeerde mode");
    case "gap":
    case "partial":
      return T("onvolledige periode");
    case "busy":
      return T("decoder bezig");
    default:
      return r ?? "onbekend";
  }
}

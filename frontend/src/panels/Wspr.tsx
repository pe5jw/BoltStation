import { useEffect, useRef, useState } from "react";
import { clockOffsetMs, clockState, fmtOffset, nowMs, ntpSettings, syncNow } from "../engine/clock";
import { getOperator } from "../engine/cw";
import { useEngine, useSignal } from "../engine/hooks";
import { playToAir, stopTxAudio, txFailure, txPlaying } from "../engine/txaudio";
import {
  distBearing,
  loadWsprTx,
  msToNextSlot,
  parseWsprMessage,
  saveWsprTx,
  WSPR_DIALS,
  WSPR_POWERS,
  wsprAudio,
  wsprEnable,
  wsprSlots,
  wsprStatus,
  type WsprSlot,
  type WsprStatus,
  wsprSymbols,
  type WsprTxSettings,
  wsprValidate,
} from "../engine/wspr";
import { pickCall } from "./Digital";
import { filterEdges } from "./Trx";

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
  const txRef = useRef(tx);
  txRef.current = tx;
  const [txOn, setTxOn] = useState(false);
  const [nextTx, setNextTx] = useState<{ at: number; tx: boolean } | null>(null);
  const [txCount, setTxCount] = useState(0);
  const [txNote, setTxNote] = useState("");
  const [now, setNow] = useState(nowMs());

  const updTx = (p: Partial<WsprTxSettings>) => {
    const n = { ...txRef.current, ...p };
    setTx(n);
    saveWsprTx(n);
  };

  // Call/locator voorinvullen uit de operatorgegevens
  useEffect(() => {
    if (!connected || (tx.call && tx.grid)) return;
    getOperator(engine)
      .then((o) => updTx({ call: tx.call || o.callsign || "", grid: tx.grid || (o.grid ?? "").slice(0, 4) }))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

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

  // Zendplanning: elke even minuut (+1 s) met kans `percent` zenden.
  // Elke 200 ms kijken of het moment er is (een lange setTimeout kan door de
  // browser uitgesteld worden); lukt zenden niet, dan staat de reden in beeld.
  useEffect(() => {
    if (!txOn) {
      setNextTx(null);
      return;
    }
    let alive = true;
    let busy = false;
    let slot = { at: nowMs() + msToNextSlot(nowMs()), tx: Math.random() * 100 < txRef.current.percent };
    setNextTx(slot);
    const next = () => {
      slot = { at: nowMs() + msToNextSlot(nowMs()), tx: Math.random() * 100 < txRef.current.percent };
      setNextTx(slot);
    };
    const tick = async () => {
      if (!alive || busy) return;
      const late = nowMs() - slot.at;
      if (late < 0) return;
      const when = utc(slot.at - 1000);
      if (!slot.tx) return next();
      if (late > 2000) {
        setTxNote(`${when}: niet gezonden, ${Math.round(late / 1000)} s te laat (venster werd door Windows afgeremd?)`);
        return next();
      }
      const s = engine.state.get();
      const t = txRef.current;
      const why =
        s?.status !== "Connected"
          ? "radio niet verbonden"
          : s.mode !== "USB" && s.mode !== "DIGU"
            ? `mode is ${s.mode} (moet USB of DIGU zijn)`
            : wsprValidate(t.call, t.grid, t.dbm);
      if (why) {
        setTxNote(`${when}: niet gezonden, ${why}`);
        return next();
      }
      busy = true;
      try {
        const audio = wsprAudio(wsprSymbols(t.call, t.grid, t.dbm), t.audioHz);
        setTxCount((c) => c + 1);
        setTxNote("");
        // Zendfilter tijdelijk op het WSPR-venster (1400–1600 Hz): de engine toetst
        // de hele zendbandbreedte aan het bandplan. Daarna het eigen filter terug
        // (DIGU/DIGL delen één zendfilter, RTTY heeft 2125/2295 Hz nodig).
        const prevLo = s?.txFilterLowHz;
        const prevHi = s?.txFilterHighHz;
        await engine.setTxFilter(1400, 1600);
        let ok = false;
        try {
          ok = await playToAir(engine, audio, { label: `WSPR ${t.call} ${t.grid} ${t.dbm}`, preMs: 0, tailMs: 60 });
        } finally {
          if (prevLo !== undefined && prevHi !== undefined && (prevLo !== 1400 || prevHi !== 1600)) await engine.setTxFilter(prevLo, prevHi);
        }
        if (!ok && alive) setTxNote(`${when}: niet (helemaal) gezonden, ${txFailure.get() ?? "handmatig gestopt"}`);
      } catch (e) {
        setTxNote(`${when}: fout bij zenden: ${String((e as Error).message ?? e)}`);
      } finally {
        busy = false;
        if (alive) next();
      }
    };
    const timer = window.setInterval(tick, 200);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [engine, txOn]);

  const stopTx = () => {
    setTxOn(false);
    if (playing?.label.startsWith("WSPR")) stopTxAudio();
  };

  const txErr = wsprValidate(tx.call, tx.grid, tx.dbm);
  const dial = state ? WSPR_DIALS.find((d) => Math.abs(d.hz - state.vfoHz) < 3000) : undefined;
  const filtOk = state ? state.filterLowHz <= 1400 && state.filterHighHz >= 1600 : true;
  const rx0 = status?.receivers?.find((r) => r.receiver === 0);
  const txNow = playing?.label.startsWith("WSPR");
  const txLeft = txNow && playing ? Math.max(0, Math.round((playing.startedMs + playing.durationMs - Date.now()) / 1000)) : 0;

  return (
    <div className="panel-body wspr">
      <div className="row wrap">
        <span className="on-label">WSPR</span>
        <span className="dim small">ontvangen en zenden; alles lokaal, er gaat niets naar WSPRnet</span>
      </div>
      <div className="row wrap small">
        <span className="dim">klok</span>
        {!ntp.enabled ? (
          <span className="dim">pc-klok zonder controle (moet op ±1 s goed staan) · NTP aanzetten: Instellingen → Koppelingen</span>
        ) : clock && !clock.error ? (
          <span className={Math.abs(clock.offsetMs) > 1000 ? "warn" : "ok"}>
            {fmtOffset(clock.offsetMs)} t.o.v. {ntp.server}, gecorrigeerd · gemeten {utc(clock.atMs)} UTC
          </span>
        ) : (
          <span className="warn">NTP: {clock?.error ?? "nog niet gemeten"}</span>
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
            {syncing ? "meten…" : "nu meten"}
          </button>
        )}
      </div>

      {status && !status.available && <div className="warn">De WSPR-decoder ontbreekt in deze engine-installatie.</div>}
      {err && <div className="warn">{err}</div>}

      {connected && state && !usbish && (
        <div className="row warn-row">
          <span className="warn">WSPR werkt in DIGU (de radio staat op {state.mode}).</span>
          <button onClick={() => engine.setMode("DIGU")}>naar DIGU</button>
        </div>
      )}
      {connected && state && state.mode === "USB" && (
        <div className="row warn-row">
          <span className="warn">Ontvangen gaat in USB, maar zenden mag volgens het bandplan alleen in DIGU.</span>
          <button onClick={() => engine.setMode("DIGU")}>naar DIGU</button>
        </div>
      )}
      {connected && state && dial?.band === "60" && (
        <div className="warn small">60 m: WSPR-zenden valt niet binnen het bandplan van de engine (IARU Regio 1); ontvangen kan wel.</div>
      )}
      {connected && state && usbish && !filtOk && (
        <div className="row warn-row">
          <span className="warn">Het filter dekt 1400–1600 Hz niet af.</span>
          <button onClick={() => engine.setFilter(...filterEdges(state.mode, 3000, 600, "wspr"))}>filter 3 kHz</button>
        </div>
      )}

      <div className="row wrap">
        <span className="dim">band</span>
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
        {state && !dial && <span className="dim small">niet op een WSPR-frequentie</span>}
      </div>

      <fieldset className="box">
        <legend>Ontvangen</legend>
        <div className="row wrap">
          <label className="row">
            <input type="checkbox" checked={rxOn} onChange={(e) => setRxOn(e.target.checked)} /> decoder aan
          </label>
          <label className="row">
            <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} /> diep zoeken (trager)
          </label>
          <span className="dim small">
            {!rxOn
              ? "uit"
              : rx0 && !rx0.usable
                ? `wacht: ${rx0.reason ?? "ontvanger niet bruikbaar"}`
                : rx0?.capturingSlotStartUnixMs
                  ? `luistert naar periode ${utc(rx0.capturingSlotStartUnixMs)} UTC`
                  : "wacht op de volgende even minuut"}
            {lastSlot &&
              ` · laatste ${utc(lastSlot.slotStartUnixMs)}: ${
                lastSlot.outcome === "decoded" ? `${lastSlot.spots.length} stations` : `overgeslagen (${skipText(lastSlot.skipReason)})`
              }`}
          </span>
          <button className="ghost" onClick={() => setRows([])}>
            lijst leeg
          </button>
        </div>
        <div className="wspr-list">
          <table className="log-table">
            <thead>
              <tr>
                <th>UTC</th>
                <th>call</th>
                <th>loc</th>
                <th>dBm</th>
                <th>SNR</th>
                <th>dt</th>
                <th>frequentie</th>
                <th>drift</th>
                <th>km</th>
                <th>richting</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} onDoubleClick={() => r.call && pickCall(r.call)} title="dubbelklik: call naar het log">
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
                    nog niets gehoord — een periode duurt 2 minuten
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </fieldset>

      <fieldset className="box">
        <legend>Zenden</legend>
        <div className="row wrap">
          <label className="row">
            <span className="dim">call</span>
            <input className="num" style={{ width: "7em" }} value={tx.call} onChange={(e) => updTx({ call: e.target.value.toUpperCase() })} />
          </label>
          <label className="row">
            <span className="dim">locator</span>
            <input className="num" style={{ width: "4.5em" }} maxLength={4} value={tx.grid} onChange={(e) => updTx({ grid: e.target.value.toUpperCase() })} />
          </label>
          <label className="row">
            <span className="dim">vermogen</span>
            <select value={tx.dbm} onChange={(e) => updTx({ dbm: Number(e.target.value) })}>
              {WSPR_POWERS.map((p) => (
                <option key={p} value={p}>
                  {p} dBm ({fmtW(p)})
                </option>
              ))}
            </select>
          </label>
          <label className="row">
            <span className="dim">toon</span>
            <input
              className="num"
              style={{ width: "4.5em" }}
              value={tx.audioHz}
              onChange={(e) => updTx({ audioHz: Math.min(1590, Math.max(1410, Number(e.target.value.replace(/\D/g, "")) || 1500)) })}
            />
            <span className="dim">Hz</span>
          </label>
          <label className="row">
            <span className="dim">zenden</span>
            <select value={tx.percent} onChange={(e) => updTx({ percent: Number(e.target.value) })}>
              {[10, 20, 25, 33, 50, 100].map((p) => (
                <option key={p} value={p}>
                  {p}% van de periodes
                </option>
              ))}
            </select>
          </label>
        </div>
        {txErr && <div className="warn small">{txErr}</div>}
        {state && dial && (
          <div className="dim small">
            zendfrequentie {((state.vfoHz + tx.audioHz) / 1e6).toFixed(6)} MHz (WSPR-venster {((dial.hz + 1400) / 1e6).toFixed(6)}–
            {((dial.hz + 1600) / 1e6).toFixed(6)}) · het vermogen is wat je meldt; stel het zendvermogen zelf in met drive
          </div>
        )}
        <div className="row wrap" style={{ marginTop: "0.4em" }}>
          {!txOn ? (
            <button
              disabled={!connected || !!txErr || !usbish}
              onClick={() => {
                if (state?.mode !== "DIGU") void engine.setMode("DIGU");
                setTxOn(true);
              }}
            >
              zenden aan
            </button>
          ) : (
            <button className="on" onClick={stopTx}>
              zenden uit
            </button>
          )}
          {txNow ? (
            <span className="warn">zendt nu · nog {txLeft} s</span>
          ) : nextTx ? (
            <span className="dim">
              volgende periode {utc(nextTx.at - 1000)} UTC over {Math.max(0, Math.round((nextTx.at - now) / 1000))} s:{" "}
              {nextTx.tx ? "zenden" : "luisteren"}
            </span>
          ) : null}
          {txCount > 0 && <span className="dim small">{txCount}× gezonden</span>}
        </div>
        {txNote && <div className="warn small">{txNote}</div>}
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
      return "zelf aan het zenden";
    case "retuned":
      return "frequentie gewijzigd";
    case "mode":
      return "verkeerde mode";
    case "gap":
    case "partial":
      return "onvolledige periode";
    case "busy":
      return "decoder bezig";
    default:
      return r ?? "onbekend";
  }
}

import { useEffect, useMemo, useRef, useState } from "react";
import { useEngine, useStation } from "../engine/hooks";
import {
  enableTci,
  fmtTime,
  isTauri,
  modeName,
  tciStatus,
  wsjtxDecodes,
  wsjtxHalt,
  wsjtxReply,
  wsjtxRunConfig,
  wsjtxRunStatus,
  wsjtxStart,
  wsjtxStatus,
  wsjtxStop,
  type WsjtxDecode,
  type WsjtxRunStatus,
  type WsjtxStatus,
} from "../engine/wsjtx";
import { StationHint } from "./Station";

import { T } from "../i18n";
// Decoder → FT8/FT4: WSJT-X draait op de achtergrond (eigen instellingen,
// TCI naar de engine), BoltStation toont de decodes en stuurt antwoorden terug.

const MAX_ROWS = 400;

export function FtPanel() {
  const engine = useEngine();
  const me = useStation();
  const [run, setRun] = useState<WsjtxRunStatus | null>(null);
  const [st, setSt] = useState<WsjtxStatus | null>(null);
  const [tciOn, setTciOn] = useState<boolean | null>(null);
  const [rows, setRows] = useState<WsjtxDecode[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [onlyCq, setOnlyCq] = useState(false);
  const [pathEdit, setPathEdit] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // status (programma, UDP, TCI) elke 1,5 s
  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    const tick = async () => {
      const [r, s, t] = await Promise.all([wsjtxRunStatus().catch(() => null), wsjtxStatus().catch(() => null), tciStatus(engine)]);
      if (!alive) return;
      setRun(r);
      setSt(s);
      setTciOn(t ? t.currentlyEnabled : null);
    };
    void tick();
    const t = window.setInterval(() => void tick(), 1500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [engine]);

  // decodes: eerst wat er al is, daarna live
  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void)[] = [];
    let dead = false;
    void wsjtxDecodes().then((d) => !dead && setRows(d.slice(-MAX_ROWS)));
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const a = await listen<WsjtxDecode>("wsjtx-decode", (e) => setRows((r) => [...r, e.payload].slice(-MAX_ROWS)));
      const b = await listen("wsjtx-clear", () => setRows([]));
      const c = await listen<WsjtxStatus>("wsjtx-status", (e) => setSt(e.payload));
      if (dead) [a, b, c].forEach((u) => u());
      else off = [a, b, c];
    });
    return () => {
      dead = true;
      off.forEach((u) => u());
    };
  }, []);

  // FT8/FT4 gekozen en WSJT-X draait nog niet: zelf starten (één keer per keer dat dit tabblad opent)
  const autoTried = useRef(false);
  useEffect(() => {
    if (!run || autoTried.current) return;
    autoTried.current = true;
    if (run.running || !run.path) return;
    setBusy(true);
    setMsg({ ok: true, text: T("WSJT-X wordt gestart…") });
    wsjtxStart(engine)
      .then(() => setMsg({ ok: true, text: T("WSJT-X gestart; de decodes komen na een tijdslot of twee.") }))
      .catch((e) => setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }))
      .finally(() => setBusy(false));
  }, [run, engine]);

  // nieuwste bovenaan: bovenaan blijven, tenzij je zelf naar beneden scrolde
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = 0;
  }, [rows]);

  const call = me.callsign.toUpperCase();
  const shown = useMemo(
    () => (onlyCq ? rows.filter((r) => /^CQ\b/.test(r.message) || (call && r.message.includes(call))) : rows).slice().reverse(),
    [rows, onlyCq, call],
  );

  if (!isTauri()) return <div className="panel-body digital"><p className="dim small">{T("Alleen in de BoltStation-app.")}</p></div>;

  const alive = !!st && st.lastMessageMs > 0 && Date.now() - st.lastMessageMs < 20000;
  const running = !!run?.running;

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ ok: true, text: ok });
      setRun(await wsjtxRunStatus());
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const saveCfg = (p: Partial<WsjtxRunStatus["config"]>) => run && act(() => wsjtxRunConfig({ ...run.config, ...p }));

  const reply = (d: WsjtxDecode) => {
    if (!alive) return setMsg({ ok: false, text: T("WSJT-X is niet verbonden.") });
    wsjtxReply(d).catch((e) => setMsg({ ok: false, text: String(e) }));
  };

  const rowClass = (d: WsjtxDecode) => {
    if (call && d.message.split(" ").includes(call)) return "ft-row ft-me";
    if (/^CQ\b/.test(d.message)) return "ft-row ft-cq";
    return "ft-row";
  };

  return (
    <div className="panel-body digital ft-page">
      <div className="row wrap">
        {running ? (
          <button disabled={busy} onClick={() => void act(wsjtxStop, T("WSJT-X gestopt."))}>
            {T("WSJT-X stoppen")}
          </button>
        ) : (
          <button className="primary" disabled={busy || !run?.path} onClick={() => void act(() => wsjtxStart(engine), T("WSJT-X gestart."))}>
            {busy ? T("bezig…") : T("WSJT-X starten")}
          </button>
        )}
        <button className="danger" disabled={!alive} onClick={() => wsjtxHalt(false).catch((e) => setMsg({ ok: false, text: String(e) }))} title={T("Halt Tx in WSJT-X")}>
          {T("Stop TX")}
        </button>
        <span className={`small ${alive ? "ok" : "dim"}`}>
          {alive
            ? T("{0} · {1} MHz{2}{3}", st!.mode || "?", (st!.dialHz / 1e6).toFixed(3), st!.transmitting ? " · ZENDT" : st!.txEnabled ? T(" · Tx aan") : "", st!.dxCall ? ` · met ${st!.dxCall}` : "")
            : running
              ? T("WSJT-X start op…")
              : T("WSJT-X draait niet")}
        </span>
        <span className="spacer" />
        <StationHint need="call+grid" />
      </div>
      {alive && st!.txMessage && (
        <div className="row small">
          <span className="dim">{T("Tx:")}</span> <code>{st!.txMessage}</code>
        </div>
      )}
      {tciOn === false && (
        <div className="row small">
          <span className="warn">{T("TCI staat uit; WSJT-X praat via TCI met de radio.")}</span>
          <button className="ghost small" disabled={busy} onClick={() => void act(() => enableTci(engine, null), T("TCI aangezet; de engine is herstart."))}>
            {T("TCI aanzetten")}
          </button>
        </div>
      )}
      {msg && <p className={msg.ok ? "ok small" : "warn small"}>{msg.text}</p>}
      {run && !run.path && (
        <div className="ft-notfound small">
          <p className="warn">
            {T("WSJT-X niet gevonden. Vul het pad naar het programma in, bijvoorbeeld")}{" "}<code>{T("C:\\WSJT\\wsjtx\\bin\\wsjtx.exe")}</code> {T("(rechtsklik op de WSJT-X-snelkoppeling → Eigenschappen → Doel).")}
          </p>
          <div className="row">
            <input className="ft-path" value={pathEdit ?? ""} onChange={(e) => setPathEdit(e.target.value.replace(/^"|"$/g, ""))} placeholder={T("C:\\WSJT\\wsjtx\\bin\\wsjtx.exe")} />
            <button
              className="primary small"
              disabled={!pathEdit?.trim()}
              onClick={() =>
                void act(async () => {
                  await wsjtxRunConfig({ ...run.config, path: (pathEdit ?? "").trim() });
                  setPathEdit(null);
                  await wsjtxStart(engine);
                }, T("WSJT-X gestart."))
              }
            >
              {T("opslaan en starten")}
            </button>
            <button className="ghost small" disabled={busy} onClick={() => void act(async () => setRun(await wsjtxRunStatus(true)))}>
              {T("opnieuw zoeken")}
            </button>
          </div>
        </div>
      )}
      {run?.lastExit && !running && <p className="dim small">{run.lastExit}</p>}

      <div className="row small">
        <label className="row">
          <input type="checkbox" checked={onlyCq} onChange={(e) => setOnlyCq(e.target.checked)} />
          {T("alleen CQ en aan mij")}
        </label>
        <button className="ghost small" onClick={() => setRows([])}>
          {T("wissen")}
        </button>
        <span className="dim">{T("klik = antwoorden (zoals dubbelklik in WSJT-X)")}</span>
      </div>
      <div
        className="ft-list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollTop < 30;
        }}
      >
        {shown.length === 0 ? (
          <p className="dim small">{alive ? T("nog geen decodes…") : T("Start WSJT-X; de decodes komen hier.")}</p>
        ) : (
          shown.map((d, i) => (
            <div key={i} className={rowClass(d)} onClick={() => reply(d)} title={T("{0} · klik om te antwoorden", modeName(d.mode))}>
              <span className="ft-t">{fmtTime(d.timeMs)}</span>
              <span className="ft-n">{d.snr > 0 ? `+${d.snr}` : d.snr}</span>
              <span className="ft-n">{d.dt.toFixed(1)}</span>
              <span className="ft-n">{d.df}</span>
              <span className="ft-m">{d.message}</span>
            </div>
          ))
        )}
      </div>

      <details className="small">
        <summary>{T("WSJT-X-programma en opstarten")}</summary>
        <div className="row wrap">
          <span className="dim">{T("programma")}</span>
          {pathEdit === null ? (
            <>
              <code>{run?.path || T("niet gevonden")}</code>
              <button className="ghost small" onClick={() => setPathEdit(run?.config.path || run?.path || "")}>
                {T("ander pad")}
              </button>
            </>
          ) : (
            <>
              <input className="ft-path" value={pathEdit} onChange={(e) => setPathEdit(e.target.value)} placeholder={T("C:\\WSJT\\wsjtx\\bin\\wsjtx.exe")} />
              <button className="ghost small" onClick={() => void saveCfg({ path: pathEdit ?? "" })?.then(() => setPathEdit(null))}>
                {T("opslaan")}
              </button>
              <button className="ghost small" onClick={() => setPathEdit(null)}>
                {T("annuleren")}
              </button>
            </>
          )}
        </div>
        <div className="row">
          <button className="ghost small" disabled={busy} onClick={() => void act(async () => setRun(await wsjtxRunStatus(true)), T("Opnieuw gezocht."))}>
            {T("opnieuw zoeken")}
          </button>
        </div>
        {!!run?.installs.length && (
          <div className="row wrap">
            <span className="dim">{T("gevonden")}</span>
            {run.installs.map((i) => (
              <button
                key={i.path}
                className={run.path === i.path ? "on small" : "ghost small"}
                title={i.path}
                onClick={() => void saveCfg({ path: i.path })}
              >
                {i.label || i.kind}
              </button>
            ))}
          </div>
        )}
        <label className="row">
          <input type="checkbox" checked={!!run?.config.autoStart} onChange={(e) => void saveCfg({ autoStart: e.target.checked })} />
          {T("WSJT-X automatisch starten met BoltStation")}
        </label>
        <p className="dim">
          {T("BoltStation start WSJT-X als een aparte instantie (\"BoltStation\") met een eigen instellingenbestand")}
          {run?.iniPath ? ` (${run.iniPath})` : ""}{T(". De eerste keer is dat een kopie van je gewone WSJT-X-instellingen. Bij elke start zet BoltStation daarin: roepnaam en locator (Instellingen → Station), TCI naar deze engine met TCI-audio, PTT via CAT, Data/Pkt en UDP naar BoltStation. Al het andere (decoderinstellingen, kleuren, macro's) kun je gewoon in WSJT-X aanpassen. Je gewone WSJT-X blijft onaangeraakt. Bij het sluiten van BoltStation stopt WSJT-X mee. JTTY en de andere modes doe je in het WSJT-X-venster.")}
        </p>
      </details>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { abortCw, sendCw, setDxCall } from "../engine/cw";
import { loadPsk, pskMode, sendPsk } from "../engine/psk";
import { digSub, pskTone } from "../engine/digmode";
import { loadStation } from "../engine/station";
import { dvkLabels, dvkPlay } from "../engine/dvk";
import { FKEY_ACK, FKEY_EVENT } from "../engine/fkeys";
import { sendRtty } from "../engine/rtty";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { stopTxAudio, txPlaying } from "../engine/txaudio";
import { CwDecoderView } from "./CwDecoder";
import { RttyMini } from "./Digital";
import { DVK_DEFAULT_LABELS, DvkEditor } from "./Dvk";
import {
  bandOf,
  CONTESTS,
  contestDef,
  defaultRst,
  deleteLog,
  deleteQso,
  exportFile,
  getLogSettings,
  hasLogStorage,
  isDupe,
  isDutchCall,
  LOG_CHANGED,
  listLogs,
  loadLog,
  type LogMeta,
  isPskMode,
  logMode,
  MACRO_LABELS,
  n1mmContact,
  n1mmSend,
  newId,
  nextNr,
  PACC_PROVINCES,
  putQso,
  type Qso,
  rate,
  saveMeta,
  setLogSettings,
  toAdif,
  toCabrillo,
  workedBefore,
} from "../engine/logbook";

import { T } from "../i18n";
import { hasLogMacros, loadLogMacros, LOG_MACRO_KEY, saveList, useStoredMacros } from "../engine/macros";
import { openMacroSettings } from "./Macros";
// Logboek met contest mode. Toetsen: Enter = ESM (volgende logische stap),
// Ctrl+Enter = loggen zonder te seinen, spatie in call = naar uitwisseling,
// F1…F8 = macro's, Esc = seinen stoppen, Alt+W = invoer wissen.

const fmtTime = (iso: string) => iso.slice(11, 16);
const fmtDate = (iso: string) => iso.slice(0, 10);
const fmtKHz = (hz: number) => (hz / 1000).toFixed(1);

interface Entry {
  call: string;
  rstS: string;
  rstR: string;
  exchR: string;
  comment: string;
  editId?: string;
}

const emptyEntry = (mode: string): Entry => ({ call: "", rstS: defaultRst(mode), rstR: defaultRst(mode), exchR: "", comment: "" });

export function LogPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  const st = useStation();
  const sub = useSignal(digSub); // logmode volgt de digimode-keuze onder DIGL/DIGU
  const mode = logMode(state?.mode);
  const freqHz = state?.vfoHz ?? 0;
  const band = bandOf(freqHz);

  const [logs, setLogs] = useState<LogMeta[]>([]);
  const [meta, setMeta] = useState<LogMeta | null>(null);
  // Eenmalig: macro's die vroeger per log werden bewaard, worden de gedeelde set (Instellingen → Macro's)
  useEffect(() => {
    if (meta?.macros && !hasLogMacros()) saveList(LOG_MACRO_KEY, meta.macros);
  }, [meta?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [qsos, setQsos] = useState<Qso[]>([]);
  const [entry, setEntry] = useState<Entry>(emptyEntry(mode));
  const [run, setRun] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [editMacros, setEditMacros] = useState(false); // alleen nog voor het spraakgeheugen (DVK)
  const macros = useStoredMacros(LOG_MACRO_KEY, loadLogMacros);
  const [armDel, setArmDel] = useState<string | null>(null);
  const [, tick] = useState(0);
  const callRef = useRef<HTMLInputElement>(null);
  const playing = useSignal(txPlaying);
  const [dvkNames, setDvkNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (hasLogStorage()) dvkLabels().then(setDvkNames).catch(() => {});
  }, [editMacros]);
  const exchRef = useRef<HTMLInputElement>(null);

  const def = contestDef(meta?.contest ?? "log");
  const contest = def.id !== "log";

  const reloadList = useCallback(async () => {
    const l = await listLogs();
    l.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""));
    setLogs(l);
    return l;
  }, []);

  const open = useCallback(async (id: string) => {
    const r = await loadLog(id);
    if (!r.meta) return;
    setMeta({ ...r.meta, id });
    setQsos(r.qsos);
    const s = await getLogSettings();
    void setLogSettings({ ...s, activeLog: id });
  }, []);

  // Start: laatst gebruikte log, anders een gewoon logboek aanmaken
  useEffect(() => {
    if (!hasLogStorage()) return;
    (async () => {
      const l = await reloadList();
      const s = await getLogSettings();
      const id = l.find((x) => x.id === s.activeLog)?.id ?? l.find((x) => x.contest === "log")?.id;
      if (id) return open(id);
      const op = await loadStation(engine);
      const m: LogMeta = { id: "logboek", name: "Logboek", contest: "log", mycall: op.callsign, myExch: "", category: "MIXED", created: new Date().toISOString() };
      await saveMeta(m);
      await reloadList();
      await open(m.id);
    })().catch((e) => setMsg({ ok: false, text: String(e) }));
  }, [engine, open, reloadList]);

  // QSO's die buiten dit venster zijn gelogd (WSJT-X): log opnieuw laden
  const metaIdRef = useRef<string | null>(null);
  metaIdRef.current = meta?.id ?? null;
  useEffect(() => {
    const h = (e: StorageEvent) => {
      if (e.key !== LOG_CHANGED || !e.newValue) return;
      try {
        const { id, call: c } = JSON.parse(e.newValue);
        if (id !== metaIdRef.current) return void reloadList();
        void loadLog(id).then((r) => setQsos(r.qsos));
        void reloadList();
        setMsg({ ok: true, text: `Gelogd via WSJT-X: ${c}` });
      } catch {
        /* niet erg */
      }
    };
    window.addEventListener("storage", h);
    return () => window.removeEventListener("storage", h);
  }, [reloadList]);

  // Call overnemen uit het Decoder-venster (dubbelklik in de RTTY-tekst)
  useEffect(() => {
    const take = (c: string) => {
      setEntry((x) => ({ ...x, call: c, exchR: x.call === c ? x.exchR : "" }));
      setDxCall(c);
      callRef.current?.focus();
    };
    const h = (e: StorageEvent) => {
      if (e.key !== "boltstation.pickCall" || !e.newValue) return;
      try {
        take(JSON.parse(e.newValue).call);
      } catch {
        /* niet erg */
      }
    };
    // dubbelklik in de decoder in dit venster zelf
    const local = (e: Event) => take((e as CustomEvent<string>).detail);
    window.addEventListener("storage", h);
    window.addEventListener("boltstation-pick-call", local);
    return () => {
      window.removeEventListener("storage", h);
      window.removeEventListener("boltstation-pick-call", local);
    };
  }, []);

  // klok/rate verversen
  useEffect(() => {
    const t = window.setInterval(() => tick((x) => x + 1), 15000);
    return () => window.clearInterval(t);
  }, []);

  // RST-standaard volgen bij modewissel (als er nog niets is ingevuld)
  useEffect(() => {
    setEntry((e) => (e.call || e.exchR ? e : { ...e, rstS: defaultRst(mode), rstR: defaultRst(mode) }));
  }, [mode]);

  const nr = nextNr(qsos);
  const sentExch = (() => {
    if (!meta) return "";
    if (def.sent === "nr") return String(entry.editId ? qsos.find((q) => q.id === entry.editId)?.nrS ?? nr : nr).padStart(3, "0");
    return meta.myExch.toUpperCase();
  })();
  const call = entry.call.trim().toUpperCase();
  const dupe = contest && isDupe(qsos, call, band, mode, def, entry.editId);
  const before = useMemo(() => workedBefore(qsos, call).slice(0, 5), [qsos, call]);

  // ── seinen ──
  const expand = (t: string) =>
    t
      .replace(/\{MYCALL\}/gi, meta?.mycall || st.callsign)
      .replace(/\{NAME\}/gi, st.name)
      .replace(/\{QTH\}/gi, st.qth)
      .replace(/\{LOC\}/gi, st.grid)
      .replace(/\{CALL\}/gi, call)
      .replace(/\{RST\}/gi, entry.rstS)
      .replace(/\{EXCH\}/gi, sentExch)
      .replace(/\{NR\}/gi, String(nr).padStart(3, "0"));

  const voice = mode === "SSB" || mode === "AM" || mode === "FM" || mode === "FREEDV";
  /** F-toets i (0…7): CW-macro of spraakgeheugen. `cwText` overschrijft de CW-tekst. */
  const sendSlot = async (i: number, cwText?: string) => {
    if (!connected) {
      setMsg({ ok: false, text: `F${i + 1}: niet verbonden met de radio.` });
      return false;
    }
    if (voice) {
      const ok = await dvkPlay(engine, i + 1).catch(() => false);
      if (ok === false && !txPlaying.get()) setMsg({ ok: false, text: `F${i + 1}: geen opname in het spraakgeheugen (of gestopt).` });
      return ok;
    }
    if (mode !== "CW" && mode !== "RTTY" && !isPskMode(mode)) {
      setMsg({ ok: false, text: `F${i + 1}: in ${mode} kan BoltStation niets zenden.` });
      return false;
    }
    const text = cwText ?? (run || !contest ? macros.run : macros.sp)[i] ?? "";
    if (!text.trim()) {
      setMsg({ ok: false, text: `F${i + 1}: macro is leeg.` });
      return false;
    }
    return transmit(text);
  };
  const transmit = async (text: string) => {
    if (!connected) return false;
    if (mode === "RTTY") return sendRtty(engine, `\n${expand(text).toUpperCase()} \n`);
    if (isPskMode(mode)) {
      const ps = loadPsk();
      const st2 = engine.state.get();
      return sendPsk(engine, `\n${expand(text)} \n`, pskTone.get(), pskMode(ps.mode), st2?.mode === "DIGL");
    }
    if (mode !== "CW") return false;
    try {
      await sendCw(engine, expand(text));
      return true;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      return false;
    }
  };
  const fkey = (i: number) => void sendSlot(i);

  // ── loggen ──
  const logIt = async () => {
    if (!meta) return false;
    if (call.length < 3) {
      setMsg({ ok: false, text: T("Geen geldige call.") });
      return false;
    }
    if (contest && !entry.exchR.trim()) {
      setMsg({ ok: false, text: `Ontvangen ${def.rcvLabel} ontbreekt.` });
      exchRef.current?.focus();
      return false;
    }
    if (def.id === "pacc" && isDutchCall(call) && !PACC_PROVINCES.includes(entry.exchR.trim().toUpperCase())) {
      setMsg({ ok: false, text: `${call} is een PA-station: provincie verwacht (${PACC_PROVINCES.join(" ")}).` });
      return false;
    }
    const old = entry.editId ? qsos.find((q) => q.id === entry.editId) : undefined;
    const q: Qso = {
      id: old?.id ?? newId(),
      time: old?.time ?? new Date().toISOString(),
      call,
      freqHz: old?.freqHz ?? freqHz,
      band: old?.band ?? band,
      mode: old?.mode ?? mode,
      rstS: entry.rstS,
      rstR: entry.rstR,
      exchS: def.id === "log" ? "" : sentExch,
      exchR: entry.exchR.trim().toUpperCase(),
      comment: entry.comment.trim() || undefined,
      name: def.id === "log" ? entry.exchR.trim() || undefined : undefined,
      nrS: def.sent === "nr" ? (old?.nrS ?? nr) : undefined,
      run: contest ? run : undefined,
      dupe: contest ? isDupe(qsos, call, old?.band ?? band, old?.mode ?? mode, def, old?.id) : undefined,
    };
    try {
      await putQso(meta.id, q);
      setQsos((l) => (old ? l.map((x) => (x.id === q.id ? q : x)) : [...l, q]));
      void reloadList();
      void n1mmSend(n1mmContact(meta, q, meta.name, old ? "contactreplace" : "contactinfo"));
      setMsg({ ok: true, text: `${old ? "Bijgewerkt" : "Gelogd"}: ${q.call}${q.dupe ? " (dubbel)" : ""}` });
      setEntry(emptyEntry(mode));
      setDxCall("");
      callRef.current?.focus();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: String(e) });
      return false;
    }
  };

  /** Enter: de logische volgende stap (Enhanced Sending Mode) */
  const esm = async () => {
    if (!contest) return void logIt();
    const hasExch = entry.exchR.trim() !== "";
    if (run) {
      if (!call) return fkey(0); // CQ
      if (!hasExch) {
        exchRef.current?.focus();
        await sendSlot(1, `${macros.run[4]} ${macros.run[1]}`); // (call +) uitwisseling
        return;
      }
      if (await logIt()) await sendSlot(2); // TU
    } else {
      if (!call) return;
      if (!hasExch) {
        exchRef.current?.focus();
        await sendSlot(3); // mijn call
        return;
      }
      if (await logIt()) await sendSlot(1); // uitwisseling
    }
  };

  // F-toetsen en Esc werken overal in dit venster (niet alleen in de invoervelden)
  const fkeyRef = useRef(fkey);
  fkeyRef.current = fkey;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const f = /^F([1-8])$/.exec(e.key);
      if (f && !editMacros) {
        e.preventDefault();
        fkeyRef.current(Number(f[1]) - 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        void abortCw(engine).catch(() => {});
        stopTxAudio();
      }
    };
    window.addEventListener("keydown", h);
    // F-toets van MIDI (via het TRX-venster): dit venster voert hem uit, met call/uitwisseling
    const st = (e: StorageEvent) => {
      if (e.key !== FKEY_EVENT || !e.newValue) return;
      try {
        const { n, id } = JSON.parse(e.newValue);
        localStorage.setItem(FKEY_ACK, id);
        fkeyRef.current(n - 1);
      } catch {
        /* niet erg */
      }
    };
    window.addEventListener("storage", st);
    return () => {
      window.removeEventListener("keydown", h);
      window.removeEventListener("storage", st);
    };
  }, [engine, editMacros]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.ctrlKey) void logIt();
      else void esm();
    } else if (e.altKey && (e.key === "w" || e.key === "W")) {
      e.preventDefault();
      setEntry(emptyEntry(mode));
      callRef.current?.focus();
    }
  };

  // ── nieuwe log ──
  const [form, setForm] = useState({ contest: "pacc", name: "", mycall: "", myExch: "", category: "MIXED", operators: "" });
  const startCreate = async () => {
    const op = await loadStation(engine);
    setForm((f) => ({ ...f, mycall: meta?.mycall || op.callsign, name: "" }));
    setCreating(true);
  };
  const create = async () => {
    const d = contestDef(form.contest);
    const year = new Date().getUTCFullYear();
    const name = form.name.trim() || (d.id === "log" ? "Logboek" : `${d.name} ${year}`);
    const id = (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "log").slice(0, 40) + "-" + newId().slice(-4);
    const m: LogMeta = {
      id,
      name,
      contest: d.id,
      mycall: form.mycall.trim().toUpperCase(),
      myExch: form.myExch.trim().toUpperCase(),
      category: d.modes.length === 1 ? d.modes[0] : form.category,
      operators: form.operators.trim().toUpperCase() || undefined,
      created: new Date().toISOString(),
    };
    if (!m.mycall) return setMsg({ ok: false, text: T("Vul je eigen call in.") });
    if ((d.sent === "myexch" || d.sent === "pacc") && d.id !== "log" && d.id !== "free" && !m.myExch)
      return setMsg({ ok: false, text: `Vul je eigen ${d.myExchLabel} in.` });
    await saveMeta(m);
    await reloadList();
    await open(id);
    setCreating(false);
    setRun(true);
    setMsg({ ok: true, text: `${name} gestart.` });
  };

  const doExport = async (kind: "adif" | "cabrillo") => {
    if (!meta) return;
    const base = `${meta.id}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
    try {
      const p =
        kind === "adif" ? await exportFile(`${base}.adi`, toAdif(meta, qsos, st)) : await exportFile(`${base}.cbr`, toCabrillo(meta, qsos));
      setMsg({ ok: true, text: `Opgeslagen: ${p}` });
    } catch (e) {
      setMsg({ ok: false, text: String(e) });
    }
  };

  const removeQso = async (q: Qso) => {
    if (!meta) return;
    if (armDel !== q.id) {
      setArmDel(q.id);
      window.setTimeout(() => setArmDel((x) => (x === q.id ? null : x)), 4000);
      return;
    }
    setArmDel(null);
    await deleteQso(meta.id, q.id);
    setQsos((l) => l.filter((x) => x.id !== q.id));
    void reloadList();
  };

  const [armDelLog, setArmDelLog] = useState(false);
  const removeLog = async () => {
    if (!meta) return;
    if (!armDelLog) {
      setArmDelLog(true);
      window.setTimeout(() => setArmDelLog(false), 4000);
      return;
    }
    setArmDelLog(false);
    await deleteLog(meta.id);
    const l = await reloadList();
    setMeta(null);
    setQsos([]);
    if (l[0]) await open(l[0].id);
  };

  const editQso = (q: Qso) => {
    setEntry({ call: q.call, rstS: q.rstS, rstR: q.rstR, exchR: q.exchR || q.name || "", comment: q.comment ?? "", editId: q.id });
    callRef.current?.focus();
  };


  const perBand = useMemo(() => {
    const r: Record<string, number> = {};
    for (const q of qsos) if (!q.dupe) r[q.band] = (r[q.band] ?? 0) + 1;
    return r;
  }, [qsos]);

  if (!hasLogStorage()) return <div className="panel-body"><p className="dim">{T("Het logboek werkt alleen in de BoltStation-app.")}</p></div>;

  return (
    <div className="panel-body log">
      <div className="row wrap log-top">
        <select value={meta?.id ?? ""} onChange={(e) => void open(e.target.value)} title={T("Actief log")}>
          {logs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({l.qsoCount ?? 0})
            </option>
          ))}
        </select>
        <button onClick={() => void startCreate()}>{T("nieuw log / contest")}</button>
        <button className="ghost" onClick={() => void doExport("adif")} title={T("ADIF-bestand in de data\\log\\export-map")}>
          {T("ADIF")}
        </button>
        {contest && (
          <button className="ghost" onClick={() => void doExport("cabrillo")} title={T("Cabrillo-bestand voor inzending, in de data\\log\\export-map")}>
            {T("Cabrillo")}
          </button>
        )}
        <button className={armDelLog ? "warn" : "ghost"} onClick={() => void removeLog()} title={T("Log naar de prullenbak (data\\log\\prullenbak)")}>
          {armDelLog ? T("zeker?") : T("verwijder log")}
        </button>
        <span className="spacer" />
        {contest && (
          <span className="log-stats mono" title={T("QSO's per uur over de laatste 10 en 60 minuten")}>
            {qsos.filter((q) => !q.dupe).length} {T("QSO ·")}{" "}{rate(qsos, 10)}/u (10m) · {rate(qsos, 60)}/u (60m)
          </span>
        )}
      </div>

      {creating && (
        <div className="log-create">
          <div className="row wrap">
            <label className="row">
              <span className="dim">{T("soort")}</span>
              <select value={form.contest} onChange={(e) => setForm({ ...form, contest: e.target.value })}>
                {CONTESTS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="row">
              <span className="dim">{T("naam")}</span>
              <input value={form.name} placeholder={`${contestDef(form.contest).name} ${new Date().getUTCFullYear()}`} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
          </div>
          <div className="row wrap">
            <label className="row">
              <span className="dim">{T("mijn call")}</span>
              <input className="log-call-in" value={form.mycall} onChange={(e) => setForm({ ...form, mycall: e.target.value.toUpperCase() })} />
            </label>
            {contestDef(form.contest).myExchLabel && (
              <label className="row" title={contestDef(form.contest).myExchHint}>
                <span className="dim">{contestDef(form.contest).myExchLabel}</span>
                {form.contest === "pacc" ? (
                  <select value={form.myExch} onChange={(e) => setForm({ ...form, myExch: e.target.value })}>
                    <option value="">{T("kies…")}</option>
                    {PACC_PROVINCES.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                ) : (
                  <input className="log-exch-in" placeholder={contestDef(form.contest).myExchHint} value={form.myExch} onChange={(e) => setForm({ ...form, myExch: e.target.value })} />
                )}
              </label>
            )}
            {contestDef(form.contest).modes.length > 1 && form.contest !== "log" && (
              <label className="row">
                <span className="dim">{T("categorie")}</span>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="MIXED">{T("mixed")}</option>
                  {contestDef(form.contest).modes.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            )}
            {form.contest !== "log" && (
              <label className="row" title={T("Bij multi-op: alle operators, gescheiden door spaties (voor Cabrillo)")}>
                <span className="dim">{T("operators")}</span>
                <input value={form.operators} placeholder={T("optioneel")} onChange={(e) => setForm({ ...form, operators: e.target.value.toUpperCase() })} />
              </label>
            )}
          </div>
          <div className="row">
            <button className="primary" onClick={() => void create()}>
              {T("starten")}
            </button>
            <button className="ghost" onClick={() => setCreating(false)}>
              {T("annuleer")}
            </button>
          </div>
        </div>
      )}

      {/* invoer */}
      <div className="log-entry" onKeyDown={onKey}>
        <div className="row wrap log-radio mono">
          <span>{fmtKHz(freqHz)} kHz</span>
          <span>{band}</span>
          <span>{mode}</span>
          {contest && (
            <button className={run ? "on" : ""} onClick={() => setRun(!run)} title={T("Run = jij roept CQ; S&P = je zoekt stations op (bepaalt wat Enter seint)")}>
              {run ? T("RUN") : "S&P"}
            </button>
          )}
          {contest && (
            <span className="dim">
              {T("ik geef:")}{" "}{entry.rstS} {sentExch}
            </span>
          )}
          {entry.editId && <span className="warn">{T("QSO bewerken")}</span>}
        </div>
        <div className="row wrap log-fields">
          <label>
            <span className="dim">{T("call")}</span>
            <input
              ref={callRef}
              className={`log-callf ${dupe ? "dupe" : ""}`}
              value={entry.call}
              autoFocus
              spellCheck={false}
              onChange={(e) => {
                const v = e.target.value.toUpperCase().replace(/\s/g, "");
                setEntry({ ...entry, call: v });
                setDxCall(v);
              }}
              onKeyDown={(e) => {
                if (e.key === " ") {
                  e.preventDefault();
                  exchRef.current?.focus();
                }
              }}
            />
          </label>
          <label>
            <span className="dim">{T("rst uit")}</span>
            <input className="log-rst" value={entry.rstS} onChange={(e) => setEntry({ ...entry, rstS: e.target.value })} />
          </label>
          <label>
            <span className="dim">{T("rst in")}</span>
            <input className="log-rst" value={entry.rstR} onChange={(e) => setEntry({ ...entry, rstR: e.target.value })} />
          </label>
          <label title={def.rcvHint}>
            <span className="dim">{def.rcvLabel}</span>
            <input
              ref={exchRef}
              className="log-exch"
              value={entry.exchR}
              spellCheck={false}
              onChange={(e) => setEntry({ ...entry, exchR: contest ? e.target.value.toUpperCase() : e.target.value })}
              onKeyDown={(e) => {
                if (e.key === " " && contest && !/\s/.test(def.rcvLabel)) {
                  e.preventDefault();
                  callRef.current?.focus();
                }
              }}
            />
          </label>
          {!contest && (
            <label className="grow">
              <span className="dim">{T("opmerking")}</span>
              <input value={entry.comment} onChange={(e) => setEntry({ ...entry, comment: e.target.value })} />
            </label>
          )}
          <button className="primary" onClick={() => void logIt()} title={T("Loggen zonder te seinen (Ctrl+Enter)")}>
            {entry.editId ? T("bijwerken") : T("log")}
          </button>
          {entry.editId && (
            <button className="ghost" onClick={() => setEntry(emptyEntry(mode))}>
              {T("annuleer")}
            </button>
          )}
        </div>
        <div className="row wrap log-info">
          {dupe && <span className="warn">{T("DUBBEL op")}{" "}{band}{def.dupeBy === "bandmode" ? ` ${mode}` : ""}</span>}
          {before.length > 0 && (
            <span className="dim">
              {T("eerder:")}{" "}{before.map((q) => `${q.band} ${q.mode} ${fmtDate(q.time)}`).join(" · ")}
            </span>
          )}
          {msg && <span className={msg.ok ? "ok" : "error"}>{msg.text}</span>}
        </div>

        {/* F-toetsen */}
        {voice && editMacros ? (
          <DvkEditor />
        ) : voice ? (
          <div className="log-fkeys">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <button key={i} onClick={() => fkey(i)} disabled={!connected} className={playing?.label === `F${i + 1}` ? "warn" : ""} title={T("Spraakgeheugen")}>
                <span className="dim">F{i + 1}</span> {dvkNames[i + 1] ?? DVK_DEFAULT_LABELS[i + 1] ?? ""}
              </button>
            ))}
          </div>
        ) : (
        <div className="log-fkeys">
          {(run || !contest ? macros.run : macros.sp).map((m, i) => (
              <button key={i} onClick={() => fkey(i)} disabled={(mode !== "CW" && mode !== "RTTY") || !connected} title={expand(m)}>
                <span className="dim">F{i + 1}</span> {MACRO_LABELS[i]}
              </button>
          ))}
        </div>
        )}
        <div className="row wrap">
          {voice ? (
            <button className="ghost" onClick={() => setEditMacros(!editMacros)}>
              {editMacros ? T("klaar") : T("spraakgeheugen bewerken")}
            </button>
          ) : (
            <button className="ghost" onClick={() => openMacroSettings("log")} title={T("Macro's beheren in Instellingen → Macro's")}>
              {T("macro's")}
            </button>
          )}
          <span className="dim small">
            {T("Enter = volgende stap · Ctrl+Enter = alleen loggen · spatie = volgend veld · Esc = stop · Alt+W = wissen")}
            {mode === "RTTY" ? T(" · ontvangen tekst: venster Decoder (dubbelklik op een call zet hem hier)") : ""}
          </span>
        </div>
      </div>

      {mode === "CW" && <CwDecoderView compact />}
      {(state?.mode === "DIGL" || state?.mode === "DIGU") && sub === "rtty" && <RttyMini />}

      {contest && Object.keys(perBand).length > 0 && (
        <div className="row wrap log-bands mono">
          {Object.entries(perBand).map(([b, n]) => (
            <span key={b}>
              {b}: {n}
            </span>
          ))}
        </div>
      )}

      <table className="log-table">
        <thead>
          <tr>
            <th>{T("datum")}</th>
            <th>{T("UTC")}</th>
            <th>kHz</th>
            <th>{T("mode")}</th>
            <th>{T("call")}</th>
            <th>{T("uit")}</th>
            <th>{T("in")}</th>
            {!contest && <th>{T("opmerking")}</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {qsos
            .slice(-300)
            .reverse()
            .map((q) => (
              <tr key={q.id} className={q.dupe ? "dupe" : ""} onDoubleClick={() => editQso(q)} title={T("Dubbelklik = bewerken")}>
                <td className="dim">{fmtDate(q.time)}</td>
                <td>{fmtTime(q.time)}</td>
                <td className="mono">{fmtKHz(q.freqHz)}</td>
                <td>{q.mode}</td>
                <td className="mono strong">{q.call}</td>
                <td className="mono">
                  {q.rstS} {q.exchS}
                </td>
                <td className="mono">
                  {q.rstR} {q.exchR || q.name}
                </td>
                {!contest && <td className="dim">{q.comment}</td>}
                <td>
                  <button className={armDel === q.id ? "warn" : "ghost"} onClick={() => void removeQso(q)}>
                    {armDel === q.id ? T("zeker?") : T("wis")}
                  </button>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

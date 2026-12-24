// Instellingen → Macro's: alle tekstmacro's per mode op één plek, met import en export.
// Het spraakgeheugen (DVK) heeft zijn eigen tabblad.
import { useEffect, useRef, useState } from "react";
import { getCwSettings, setCwSettings } from "../engine/cw";
import { useEngine } from "../engine/hooks";
import { exportFile, MACRO_LABELS } from "../engine/logbook";
import {
  CW_MACRO_REV_KEY,
  exportMacros,
  HELL_MACRO_KEY,
  importMacros,
  loadHellMacros,
  loadLogMacros,
  LOG_MACRO_KEY,
  saveList,
  useStoredMacros,
} from "../engine/macros";
import { loadPskMacros, PSK_MACRO_KEY } from "../engine/psk";
import { loadRttyMacros, RTTY_MACRO_KEY } from "../engine/rtty";
import { T } from "../i18n";

type ModeId = "cw" | "rtty" | "psk" | "hell" | "log";
const MODES: { id: ModeId; title: string }[] = [
  { id: "cw", title: T("CW") },
  { id: "rtty", title: T("RTTY") },
  { id: "psk", title: T("PSK") },
  { id: "hell", title: T("Hell") },
  { id: "log", title: T("Log / contest") },
];
const TAB_KEY = "boltstation.macroTab";

const isTauri = () => "__TAURI_INTERNALS__" in window;

/** Lijst van tekstvelden F1…Fn. */
function MacroList({ list, labels, onChange }: { list: string[]; labels?: string[]; onChange: (i: number, v: string) => void }) {
  return (
    <div className="macro-list">
      {list.map((m, i) => (
        <label key={i} className="macro-row">
          <span className="dim">
            F{i + 1}
            {labels?.[i] ? ` · ${T(labels[i])}` : ""}
          </span>
          <input value={m} onChange={(e) => onChange(i, e.target.value)} spellCheck={false} />
        </label>
      ))}
    </div>
  );
}

function StoredList({ storageKey, load, hint }: { storageKey: string; load: () => string[]; hint: string }) {
  const list = useStoredMacros(storageKey, load);
  const [local, setLocal] = useState(list);
  useEffect(() => setLocal(list), [list]);
  return (
    <>
      <MacroList
        list={local}
        onChange={(i, v) => {
          const n = [...local];
          n[i] = v;
          setLocal(n);
          saveList(storageKey, n);
        }}
      />
      <div className="row wrap">
        <button
          className="ghost"
          onClick={() => {
            localStorage.removeItem(storageKey);
            setLocal(load());
          }}
        >
          {T("standaard terugzetten")}
        </button>
        <span className="dim small">{hint}</span>
      </div>
    </>
  );
}

function CwList() {
  const engine = useEngine();
  const [list, setList] = useState<string[] | null>(null);
  const [err, setErr] = useState("");
  const timer = useRef(0);
  const reload = () =>
    getCwSettings(engine)
      .then((s) => setList(s.macros))
      .catch((e) => setErr((e as Error).message));
  useEffect(() => {
    void reload();
    const h = (e: StorageEvent) => e.key === CW_MACRO_REV_KEY && void reload();
    window.addEventListener("storage", h);
    return () => window.removeEventListener("storage", h);
  }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return <p className="dim">{err || T("laden…")}</p>;
  return (
    <>
      <MacroList
        list={list}
        onChange={(i, v) => {
          const n = [...list];
          n[i] = v;
          setList(n);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            setCwSettings(engine, { macros: n })
              .then(() => localStorage.setItem(CW_MACRO_REV_KEY, String(Date.now())))
              .catch((e) => setErr((e as Error).message));
          }, 400);
        }}
      />
      <p className="dim small">
        {T("{MYCALL} {NAME} {QTH} {LOC} {CALL} {RST}")} {T("worden ingevuld. Prosigns: <AR> <SK> <KN> <BT> <BK>")}{" "}
        {T("De CW-macro's staan in de engine en gelden ook voor MIDI en de F-toetsen.")}
      </p>
      {err && <p className="error small">{err}</p>}
    </>
  );
}

function LogList() {
  const m = useStoredMacros(LOG_MACRO_KEY, loadLogMacros);
  const [local, setLocal] = useState(m);
  useEffect(() => setLocal(m), [m]);
  const set = (which: "run" | "sp", i: number, v: string) => {
    const n = { ...local, [which]: local[which].map((x, k) => (k === i ? v : x)) };
    setLocal(n);
    saveList(LOG_MACRO_KEY, n);
  };
  return (
    <>
      <div className="macro-cols">
        <div>
          <div className="dim small">{T("Run")}</div>
          <MacroList list={local.run} labels={MACRO_LABELS} onChange={(i, v) => set("run", i, v)} />
        </div>
        <div>
          <div className="dim small">{T("S&P")}</div>
          <MacroList list={local.sp} labels={MACRO_LABELS} onChange={(i, v) => set("sp", i, v)} />
        </div>
      </div>
      <div className="row wrap">
        <button
          className="ghost"
          onClick={() => {
            localStorage.removeItem(LOG_MACRO_KEY);
            setLocal(loadLogMacros());
          }}
        >
          {T("standaard terugzetten")}
        </button>
        <span className="dim small">
          {T("F1…F8 in het Log-venster, in CW, RTTY en PSK.")} {T("{MYCALL} {CALL} {RST} {EXCH} {NR}")} {T("worden ingevuld.")}{" "}
          {T("Zonder contest gebruikt het Log de Run-macro's.")}
        </span>
      </div>
    </>
  );
}

export function MacrosPanel() {
  const engine = useEngine();
  const [mode, setMode] = useState<ModeId>(() => (MODES.find((m) => m.id === localStorage.getItem(TAB_KEY))?.id ?? "cw") as ModeId);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // een ander venster vraagt om een bepaalde mode (knop "macro's" in Decoder of Log)
  useEffect(() => {
    const h = (e: StorageEvent) => {
      const m = MODES.find((x) => x.id === e.newValue);
      if (e.key === TAB_KEY && m) setMode(m.id);
    };
    window.addEventListener("storage", h);
    return () => window.removeEventListener("storage", h);
  }, []);
  const choose = (m: ModeId) => {
    setMode(m);
    localStorage.setItem(TAB_KEY, m);
  };

  const doExport = async () => {
    try {
      // per mode een eigen bestand, met de mode in de naam
      const data = JSON.stringify(await exportMacros(engine, mode), null, 2);
      const name = `boltstation-macros-${mode}-${new Date().toISOString().slice(0, 10)}.json`;
      if (isTauri()) {
        const path = await exportFile(name, data);
        setMsg({ ok: true, text: T("Opgeslagen: {0}", path) });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
        a.download = name;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        setMsg({ ok: true, text: T("Gedownload: {0}", name) });
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <div className="panel-body macros-page">
      <h3>{T("Macro's")}</h3>
      <div className="row wrap">
        {MODES.map((m) => (
          <button key={m.id} className={mode === m.id ? "on" : ""} onClick={() => choose(m.id)}>
            {T(m.title)}
          </button>
        ))}
        <span className="spacer" />
        <button className="ghost" onClick={() => void doExport()} title={T("De macro's van deze mode opslaan in een eigen bestand (mode staat in de naam)")}>
          {T("exporteren")}
        </button>
        <button className="ghost" onClick={() => fileRef.current?.click()} title={T("Macro's uit een eerder geëxporteerd bestand overnemen")}>
          {T("importeren")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            f.text()
              .then((t) => importMacros(engine, t))
              .then((done) =>
                setMsg(done.length ? { ok: true, text: T("Overgenomen: {0}", done.join(", ")) } : { ok: false, text: T("Niets overgenomen: het bestand bevat geen bruikbare macro's.") }),
              )
              .catch((er) => setMsg({ ok: false, text: T((er as Error).message) }));
          }}
        />
      </div>
      {msg && <p className={msg.ok ? "ok small" : "error small"}>{msg.text}</p>}

      <div className="macro-mode">
        {mode === "cw" ? (
          <CwList />
        ) : mode === "rtty" ? (
          <StoredList
            key="rtty"
            storageKey={RTTY_MACRO_KEY}
            load={loadRttyMacros}
            hint={T("Decoder → RTTY en de F-toetsen in RTTY. {MYCALL} {NAME} {QTH} {LOC} {CALL} worden ingevuld.")}
          />
        ) : mode === "psk" ? (
          <StoredList
            key="psk"
            storageKey={PSK_MACRO_KEY}
            load={loadPskMacros}
            hint={T("Decoder → PSK en de F-toetsen in PSK. {MYCALL} {NAME} {QTH} {LOC} {CALL} worden ingevuld.")}
          />
        ) : mode === "hell" ? (
          <StoredList
            key="hell"
            storageKey={HELL_MACRO_KEY}
            load={loadHellMacros}
            hint={T("Decoder → Hell. {MYCALL} {NAME} {QTH} {LOC} {CALL} worden ingevuld.")}
          />
        ) : (
          <LogList />
        )}
      </div>
      <p className="dim small">{T("Wijzigingen gelden meteen in alle vensters. Het spraakgeheugen voor SSB staat onder DVK.")}</p>
    </div>
  );
}

/** Instellingen → Macro's openen, op het tabblad van een mode. */
export function openMacroSettings(mode: ModeId) {
  try {
    localStorage.setItem(TAB_KEY, mode);
  } catch {
    /* niet erg */
  }
  void import("../ui/windows").then(({ openSettingsTab }) => openSettingsTab("macros"));
}

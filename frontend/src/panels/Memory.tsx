import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEngine, useSignal } from "../engine/hooks";
import { exportFile } from "../engine/logbook";
import {
  bandOrder,
  deleteMany,
  deleteMemory,
  exportCsv,
  importCsv,
  importMemoryFile,
  memBand,
  memoriesToFile,
  moveToGroup,
  fmtFreq,
  lastRecalledId,
  listMemories,
  type Memory,
  overwriteWithCurrent,
  recallMemory,
  rememberRecalled,
  saveCurrent,
  suggestName,
  updateMemory,
} from "../engine/memories";

import { T } from "../i18n";
// Geheugenkanalen: huidige frequentie/mode/filter opslaan, oproepen, hernoemen,
// overschrijven, in groepen ordenen. Opslag in de engine-database (<install>/data).

const ALL = "\u0000alle";
const isTauri = () => "__TAURI_INTERNALS__" in window;
type SortKey = "name" | "freq" | "band" | "mode" | "group";

/** Bestand opslaan: in de app in de exportmap, in de browser als download. */
async function saveFile(name: string, data: string, type: string) {
  if (isTauri()) return T("Opgeslagen: {0}", await exportFile(name, data));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return T("Gedownload: {0}", name);
}
const slug = (x: string) => x.replace(/[^A-Za-z0-9-]+/g, "").toLowerCase() || "x";

export function MemoryPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";

  const [list, setList] = useState<Memory[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [filterGroup, setFilterGroup] = useState<string>(ALL);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [group, setGroup] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; group: string } | null>(null);
  const [armDelete, setArmDelete] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(lastRecalledId());
  const [filterBand, setFilterBand] = useState<string>(ALL);
  const [filterMode, setFilterMode] = useState<string>(ALL);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "freq", dir: 1 });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [moveTo, setMoveTo] = useState("");
  const [armBulk, setArmBulk] = useState(false);
  const [importHow, setImportHow] = useState<"add" | "replace">("add");
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      const r = await listMemories(engine, { query: search || undefined, group: filterGroup === ALL ? undefined : filterGroup || null });
      setList(r.memories);
      setGroups(r.groups.map((g) => g.group).filter((g): g is string => !!g));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  }, [engine, search, filterGroup]);

  useEffect(() => {
    void reload();
  }, [reload]);
  // Andere vensters (MIDI) kunnen ook oproepen of opslaan: af en toe verversen
  useEffect(() => {
    const t = window.setInterval(() => {
      setCurrent(lastRecalledId());
      if (!editing) void reload();
    }, 3000);
    return () => window.clearInterval(t);
  }, [reload, editing]);

  const run = async (f: () => Promise<unknown>, ok?: string) => {
    try {
      await f();
      if (ok) setMsg({ ok: true, text: ok });
      await reload();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };

  const suggestion = suggestName(state?.vfoHz, state?.mode);
  const save = () =>
    run(async () => {
      const m = await saveCurrent(engine, name || suggestion, group || null);
      rememberRecalled(m.id);
      setCurrent(m.id);
      setName("");
    }, "Opgeslagen.");

  const recall = (m: Memory) =>
    run(async () => {
      await recallMemory(engine, m);
      rememberRecalled(m.id);
      setCurrent(m.id);
    }, `${m.name} opgeroepen.`);

  const del = (m: Memory) => {
    if (armDelete !== m.id) {
      setArmDelete(m.id);
      window.setTimeout(() => setArmDelete((x) => (x === m.id ? null : x)), 4000);
      return;
    }
    setArmDelete(null);
    void run(() => deleteMemory(engine, m), `${m.name} verwijderd.`);
  };

  const commitEdit = (m: Memory) => {
    if (!editing) return;
    const e = editing;
    setEditing(null);
    void run(() => updateMemory(engine, m, { name: e.name.trim() || m.name, group: e.group.trim() || null }), "Gewijzigd.");
  };

  const bw = (m: Memory) =>
    m.filterLowHz != null && m.filterHighHz != null ? `${((m.filterHighHz - m.filterLowHz) / 1000).toFixed(1)}k` : "";

  const groupOptions = useMemo(() => [...groups].sort((a, b) => a.localeCompare(b)), [groups]);
  const bandOptions = useMemo(() => [...new Set(list.map((m) => memBand(m.frequencyHz)))].sort((a, b) => bandOrder(a) - bandOrder(b)), [list]);
  const modeOptions = useMemo(() => [...new Set(list.map((m) => m.mode ?? ""))].filter(Boolean).sort(), [list]);
  const shown = useMemo(() => {
    const v = list.filter(
      (m) => (filterBand === ALL || memBand(m.frequencyHz) === filterBand) && (filterMode === ALL || (m.mode ?? "") === filterMode),
    );
    const key = (m: Memory): string | number =>
      sort.key === "name" ? m.name.toLowerCase()
      : sort.key === "freq" ? m.frequencyHz
      : sort.key === "band" ? bandOrder(memBand(m.frequencyHz)) * 1e12 + m.frequencyHz
      : sort.key === "mode" ? `${m.mode ?? ""}|${String(m.frequencyHz).padStart(12, "0")}`
      : `${m.group ?? "~"}|${String(m.frequencyHz).padStart(12, "0")}`;
    return v.sort((a, b) => (key(a) < key(b) ? -sort.dir : key(a) > key(b) ? sort.dir : 0));
  }, [list, filterBand, filterMode, sort]);
  const selected = shown.filter((m) => sel.has(m.id));
  const allSel = shown.length > 0 && selected.length === shown.length;
  const toggle = (id: string) =>
    setSel((s0) => {
      const s1 = new Set(s0);
      if (s1.has(id)) s1.delete(id);
      else s1.add(id);
      return s1;
    });
  const th = (k: SortKey, label: string) => (
    <th className="mem-sort" onClick={() => setSort((x) => ({ key: k, dir: x.key === k ? (-x.dir as 1 | -1) : 1 }))} title={T("Klik = sorteren")}>
      {label}
      {sort.key === k ? (sort.dir > 0 ? " ▲" : " ▼") : ""}
    </th>
  );

  const bulkDelete = () => {
    if (!armBulk) {
      setArmBulk(true);
      window.setTimeout(() => setArmBulk(false), 4000);
      return;
    }
    setArmBulk(false);
    const n = selected.length;
    void run(async () => {
      await deleteMany(engine, selected);
      setSel(new Set());
    }, T("{0} kanalen gewist.", n));
  };

  const doExport = (which: Memory[]) =>
    run(async () => {
      const scope = {
        band: filterBand === ALL ? undefined : filterBand,
        mode: filterMode === ALL ? undefined : filterMode,
        group: filterGroup === ALL ? undefined : filterGroup || T("zonder groep"),
      };
      const parts = [scope.band ?? "alle-banden", scope.mode ?? "alle-modes"].map(slug);
      if (scope.group) parts.push(slug(scope.group));
      const name = `boltstation-geheugens-${parts.join("-")}-${new Date().toISOString().slice(0, 10)}.json`;
      setMsg({ ok: true, text: await saveFile(name, JSON.stringify(memoriesToFile(which, scope), null, 2), "application/json") });
    });

  const doExportCsv = () =>
    run(async () => {
      const name = `boltstation-geheugens-alles-${new Date().toISOString().slice(0, 10)}.csv`;
      setMsg({ ok: true, text: await saveFile(name, await exportCsv(engine), "text/csv") });
    });

  const onFile = (f: File) =>
    void run(async () => {
      const text = await f.text();
      if (f.name.toLowerCase().endsWith(".csv")) {
        const r = await importCsv(engine, text);
        setMsg({ ok: true, text: T("CSV geladen: {0} nieuw, {1} bijgewerkt, {2} overgeslagen.", r.added, r.updated, r.skipped) });
      } else {
        const r = await importMemoryFile(engine, text, importHow);
        const base = T("Geladen: {0} nieuw, {1} overgeslagen (bestond al)", r.added, r.skipped);
        const rem = r.removed ? T(", {0} oude kanalen van dezelfde band en mode gewist", r.removed) : "";
        const fail = r.failed.length ? ` · ${T("niet gelukt")}: ${r.failed.slice(0, 3).join("; ")}` : "";
        setMsg({ ok: r.failed.length === 0, text: base + rem + "." + fail });
      }
    });

  return (
    <div className="panel-body memory">
      <h3>{T("Huidige frequentie opslaan")}</h3>
      <div className="row wrap">
        <input
          className="mem-name"
          placeholder={suggestion || T("naam")}
          value={name}
          disabled={off}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void save()}
          title={T("Naam van het kanaal (leeg = frequentie en mode)")}
        />
        <input
          className="mem-group"
          list="mem-groups"
          placeholder={T("groep (optioneel)")}
          value={group}
          disabled={off}
          onChange={(e) => setGroup(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void save()}
        />
        <datalist id="mem-groups">
          {groupOptions.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <button className="primary" disabled={off} onClick={() => void save()} title={T("Frequentie, mode en filter van nu opslaan")}>
          {T("opslaan")}
        </button>
        {msg && <span className={msg.ok ? "ok small" : "error small"}>{msg.text}</span>}
      </div>

      <h3>{T("Kanalen")}</h3>
      <div className="row wrap">
        <input className="mem-search" placeholder={T("zoeken…")} value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={filterGroup} onChange={(e) => setFilterGroup(e.target.value)}>
          <option value={ALL}>{T("alle groepen")}</option>
          <option value="">{T("zonder groep")}</option>
          {groupOptions.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <select value={filterBand} onChange={(e) => setFilterBand(e.target.value)} title={T("Alleen deze band")}>
          <option value={ALL}>{T("alle banden")}</option>
          {bandOptions.map((b) => (
            <option key={b} value={b}>
              {b === "overig" ? T("overig") : b}
            </option>
          ))}
        </select>
        <select value={filterMode} onChange={(e) => setFilterMode(e.target.value)} title={T("Alleen deze mode")}>
          <option value={ALL}>{T("alle modes")}</option>
          {modeOptions.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <span className="dim small">
          {shown.length} {T("kanalen · dubbelklik = oproepen")}
        </span>
      </div>
      {selected.length > 0 && (
        <div className="row wrap mem-bulk">
          <span>{T("{0} geselecteerd:", selected.length)}</span>
          <input list="mem-groups" placeholder={T("groep (leeg = zonder groep)")} value={moveTo} onChange={(e) => setMoveTo(e.target.value)} />
          <button
            onClick={() => void run(() => moveToGroup(engine, selected, moveTo.trim() || null), T("{0} kanalen verplaatst.", selected.length))}
            title={T("De geselecteerde kanalen in deze groep zetten")}
          >
            {T("naar groep")}
          </button>
          <button className="ghost" onClick={() => void doExport(selected)} title={T("Alleen de geselecteerde kanalen opslaan in een bestand")}>
            {T("exporteren")}
          </button>
          <button className={armBulk ? "warn" : "ghost"} onClick={bulkDelete}>
            {armBulk ? T("zeker?") : T("wissen")}
          </button>
          <button className="ghost" onClick={() => setSel(new Set())}>
            {T("selectie weg")}
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="dim small">{T("Nog geen kanalen. Stem af en klik op opslaan.")}</p>
      ) : (
        <table className="mem-table">
          <thead>
            <tr>
              <th className="mem-check">
                <input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(shown.map((m) => m.id)))} title={T("Alles wat zichtbaar is selecteren")} />
              </th>
              {th("name", T("naam"))}
              {th("freq", T("frequentie"))}
              {th("band", T("band"))}
              {th("mode", T("mode"))}
              <th>{T("filter")}</th>
              {th("group", T("groep"))}
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((m) =>
              editing?.id === m.id ? (
                <tr key={m.id} className="editing">
                  <td />
                  <td>
                    <input
                      autoFocus
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      onKeyDown={(e) => (e.key === "Enter" ? commitEdit(m) : e.key === "Escape" && setEditing(null))}
                    />
                  </td>
                  <td className="mono">{fmtFreq(m.frequencyHz)}</td>
                  <td>{memBand(m.frequencyHz)}</td>
                  <td>{m.mode ?? ""}</td>
                  <td className="mono">{bw(m)}</td>
                  <td>
                    <input
                      list="mem-groups"
                      value={editing.group}
                      onChange={(e) => setEditing({ ...editing, group: e.target.value })}
                      onKeyDown={(e) => (e.key === "Enter" ? commitEdit(m) : e.key === "Escape" && setEditing(null))}
                    />
                  </td>
                  <td className="mem-actions">
                    <button className="primary" onClick={() => commitEdit(m)}>
                      {T("ok")}
                    </button>
                    <button className="ghost" onClick={() => setEditing(null)}>
                      {T("annuleer")}
                    </button>
                  </td>
                </tr>
              ) : (
                <tr key={m.id} className={current === m.id ? "current" : ""} onDoubleClick={() => !off && void recall(m)}>
                  <td className="mem-check">
                    <input type="checkbox" checked={sel.has(m.id)} onChange={() => toggle(m.id)} />
                  </td>
                  <td>{m.name}</td>
                  <td className="mono">{fmtFreq(m.frequencyHz)}</td>
                  <td className="dim">{memBand(m.frequencyHz) === "overig" ? "" : memBand(m.frequencyHz)}</td>
                  <td>{m.mode ?? ""}</td>
                  <td className="mono">{bw(m)}</td>
                  <td className="dim">{m.group ?? ""}</td>
                  <td className="mem-actions">
                    <button disabled={off} onClick={() => void recall(m)} title={T("Frequentie, mode en filter instellen")}>
                      {T("oproepen")}
                    </button>
                    <button
                      className="ghost"
                      disabled={off}
                      onClick={() => void run(() => overwriteWithCurrent(engine, m), `${m.name} bijgewerkt met de huidige frequentie.`)}
                      title={T("Dit kanaal overschrijven met de frequentie, mode en filter van nu (naam en groep blijven)")}
                    >
                      {T("bijwerken")}
                    </button>
                    <button className="ghost" onClick={() => setEditing({ id: m.id, name: m.name, group: m.group ?? "" })} title={T("Naam of groep wijzigen")}>
                      {T("hernoem")}
                    </button>
                    <button className={armDelete === m.id ? "warn" : "ghost"} onClick={() => del(m)} title={T("Kanaal verwijderen")}>
                      {armDelete === m.id ? T("zeker?") : T("wis")}
                    </button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
      <h3>{T("Opslaan en laden")}</h3>
      <div className="row wrap">
        <button onClick={() => void doExport(shown)} disabled={shown.length === 0} title={T("De kanalen die nu zichtbaar zijn (met je filter op band, mode en groep) opslaan in een bestand")}>
          {T("exporteren")} ({shown.length})
        </button>
        <button className="ghost" onClick={() => void doExportCsv()} title={T("Alle kanalen als CSV (Zeus-formaat), ook te openen in een spreadsheet")}>
          {T("alles als CSV")}
        </button>
        <span className="spacer" />
        <label className="row" title={T("Erbij: het bestand toevoegen aan wat er al is; kanalen die precies zo al bestaan worden overgeslagen.")}>
          <input type="radio" checked={importHow === "add"} onChange={() => setImportHow("add")} />
          {T("erbij")}
        </label>
        <label className="row" title={T("Vervangen: eerst de kanalen wissen met een band en mode die in het bestand zitten (bv. alle 40m-CW), dan het bestand laden. Andere banden en modes blijven staan.")}>
          <input type="radio" checked={importHow === "replace"} onChange={() => setImportHow("replace")} />
          {T("vervangen per band en mode")}
        </label>
        <button onClick={() => fileRef.current?.click()} title={T("Een geheugenbestand (.json) van BoltStation laden, of een CSV in Zeus- of CHIRP-formaat")}>
          {T("importeren")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.csv,application/json,text/csv"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onFile(f);
          }}
        />
      </div>
      <p className="dim small">
        {T("Tip: zet het filter op een band en mode (bv. 40m en CW) en exporteer; zo maak je per band en mode een eigen set die je later weer laadt.")}
      </p>
      {off && <p className="dim small">{T("Verbind met de radio om kanalen op te slaan of op te roepen.")}</p>}
    </div>
  );
}

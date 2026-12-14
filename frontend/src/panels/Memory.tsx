import { useCallback, useEffect, useMemo, useState } from "react";
import { useEngine, useSignal } from "../engine/hooks";
import {
  deleteMemory,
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
        <span className="dim small">{list.length} {T("kanalen · dubbelklik = oproepen")}</span>
      </div>

      {list.length === 0 ? (
        <p className="dim small">{T("Nog geen kanalen. Stem af en klik op opslaan.")}</p>
      ) : (
        <table className="mem-table">
          <thead>
            <tr>
              <th>{T("naam")}</th>
              <th>{T("frequentie")}</th>
              <th>{T("mode")}</th>
              <th>{T("filter")}</th>
              <th>{T("groep")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((m) =>
              editing?.id === m.id ? (
                <tr key={m.id} className="editing">
                  <td>
                    <input
                      autoFocus
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      onKeyDown={(e) => (e.key === "Enter" ? commitEdit(m) : e.key === "Escape" && setEditing(null))}
                    />
                  </td>
                  <td className="mono">{fmtFreq(m.frequencyHz)}</td>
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
                  <td>{m.name}</td>
                  <td className="mono">{fmtFreq(m.frequencyHz)}</td>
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
      {off && <p className="dim small">{T("Verbind met de radio om kanalen op te slaan of op te roepen.")}</p>}
    </div>
  );
}

import { useEffect, useState } from "react";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { gridError, saveStation, type StationInfo } from "../engine/station";
import { openSettingsTab } from "../ui/windows";

import { T } from "../i18n";
/** Instellingen → Station: roepnaam, locator, naam, QTH. Eén plek voor alle modes en het log. */
export function StationPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  const saved = useStation();
  const [f, setF] = useState<StationInfo>(saved);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // als de opgeslagen gegevens binnenkomen (of elders wijzigen): formulier bijwerken
  useEffect(() => setF(saved), [saved]);

  const dirty = f.callsign !== saved.callsign || f.grid !== saved.grid || f.name !== saved.name || f.qth !== saved.qth;
  const gErr = gridError(f.grid);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await saveStation(engine, f);
      setMsg({ ok: true, text: T("Opgeslagen.") });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel-body station-page">
      <h3>{T("Station")}</h3>
      <div className="station-grid">
        <label>
          <span className="dim">{T("Roepnaam")}</span>
          <input
            value={f.callsign}
            onChange={(e) => setF({ ...f, callsign: e.target.value.toUpperCase().replace(/\s/g, "") })}
            placeholder={T("PE5JW")}
            spellCheck={false}
          />
        </label>
        <label>
          <span className="dim">{T("Locator")}</span>
          <input
            value={f.grid}
            onChange={(e) => setF({ ...f, grid: e.target.value.replace(/\s/g, "").slice(0, 6) })}
            placeholder={T("JO32kf")}
            spellCheck={false}
            className={gErr ? "bad" : ""}
          />
        </label>
        <label>
          <span className="dim">{T("Naam")}</span>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={T("Joeri")} />
        </label>
        <label>
          <span className="dim">{T("QTH")}</span>
          <input value={f.qth} onChange={(e) => setF({ ...f, qth: e.target.value })} placeholder={T("woonplaats")} />
        </label>
      </div>
      <div className="row">
        <button className="primary" disabled={!connected || !dirty || !!gErr || busy || !f.callsign.trim()} onClick={() => void save()}>
          {T("Opslaan")}
        </button>
        {dirty && <button className="ghost" onClick={() => setF(saved)}>{T("Herstellen")}</button>}
        {gErr && <span className="warn small">{gErr}</span>}
        {!connected && <span className="dim small">{T("Opslaan kan als de engine draait.")}</span>}
        {msg && <span className={msg.ok ? "ok small" : "warn small"}>{msg.text}</span>}
      </div>
      <p className="dim small">
        {T("Dit gebruiken CW, RTTY, PSK31, WSPR, de F-toetsen en het logboek. In macro's:")}{" "}{T("{MYCALL}")} {T("{NAME}")} {T("{QTH}")}{" "}
        {T("{LOC}")} {T("(en")}{" "}{T("{CALL}")} {T("voor het tegenstation). In de ADIF-export komen ze als STATION_CALLSIGN, MY_GRIDSQUARE, MY_NAME en MY_CITY. WSPR zendt alleen de eerste 4 tekens van de locator. Alles blijft op deze pc, in de data-map.")}
      </p>
    </div>
  );
}

/** Korte regel in andere panelen: eigen call/locator, met een knop naar Instellingen → Station. */
export function StationHint({ need = "call" }: { need?: "call" | "call+grid" }) {
  const s = useStation();
  const missing = !s.callsign || (need === "call+grid" && !s.grid);
  return (
    <span className={missing ? "warn small station-hint" : "dim small station-hint"}>
      {missing ? (need === "call+grid" ? T("Vul je roepnaam en locator in") : T("Vul je roepnaam in")) : `${s.callsign}${s.grid ? ` · ${s.grid}` : ""}`}
      <button className="ghost small" onClick={() => void openSettingsTab("station")} title={T("Instellingen → Station")}>
        {missing ? T("Instellingen → Station") : T("wijzigen")}
      </button>
    </span>
  );
}

import { useEffect, useState } from "react";
import { getLevel, getRegions, type PlanLevel, type Region, setLevel, setRegion } from "../engine/bandplan";
import { useEngine, useSignal } from "../engine/hooks";

import { T } from "../i18n";
// Instellingen → Hardware → Bandplan: hoe streng de engine het zenden toetst.

const LEVELS: { id: PlanLevel; label: string; uitleg: string }[] = [
  { id: "standaard", label: T("standaard bandplan"), uitleg: T("Per bandstuk alleen de modes uit het bandplan (bv. 7,000–7,040 alleen CW).") },
  { id: "vrij", label: T("modes vrij"), uitleg: T("Alle modes overal binnen de amateurbanden; buiten de banden zenden blijft geblokkeerd.") },
  { id: "geen", label: T("geen controle"), uitleg: T("De engine toetst helemaal niets meer, ook niet de bandgrenzen. Je bent zelf verantwoordelijk.") },
];

export function BandPlanPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";
  const [regions, setRegions] = useState<Region[]>([]);
  const [cur, setCur] = useState<{ level: PlanLevel; regionId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [arm, setArm] = useState(false);

  const load = () =>
    getLevel(engine)
      .then(setCur)
      .catch((e) => setMsg({ t: String(e.message ?? e), bad: true }));
  useEffect(() => {
    getRegions(engine).then(setRegions).catch(() => {});
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  const apply = async (level: PlanLevel, regionId = cur?.regionId) => {
    if (!regionId) return;
    setBusy(true);
    try {
      await setLevel(engine, level, regionId);
      await load();
      setMsg({ t: LEVELS.find((l) => l.id === level)!.label + " ingesteld" });
    } catch (e) {
      setMsg({ t: String((e as Error).message ?? e), bad: true });
    } finally {
      setBusy(false);
      setArm(false);
    }
  };

  return (
    <div className="agc-full">
      <div className="row wrap">
        {LEVELS.map((l) => (
          <button
            key={l.id}
            disabled={busy || off || !cur}
            className={cur?.level === l.id ? "on" : l.id === "geen" && arm ? "warn" : ""}
            title={l.uitleg}
            onClick={() => {
              if (l.id === "geen" && cur?.level !== "geen" && !arm) {
                setArm(true);
                window.setTimeout(() => setArm(false), 5000);
                return;
              }
              void apply(l.id);
            }}
          >
            {l.id === "geen" && arm ? T("klik nogmaals: alle controle uit") : l.label}
          </button>
        ))}
        <span className="sep" />
        <span className="dim">{T("regio")}</span>
        <select
          disabled={busy || !cur}
          value={cur?.regionId ?? ""}
          onChange={async (e) => {
            const id = e.target.value;
            setBusy(true);
            try {
              await setRegion(engine, id);
              // het gekozen niveau ook voor de nieuwe regio toepassen
              if (cur && cur.level !== "standaard") await setLevel(engine, cur.level, id);
              await load();
            } catch (err) {
              setMsg({ t: String((err as Error).message ?? err), bad: true });
            } finally {
              setBusy(false);
            }
          }}
        >
          {regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.displayName}
            </option>
          ))}
        </select>
      </div>
      {cur && <p className="dim small">{LEVELS.find((l) => l.id === cur.level)?.uitleg}</p>}
      {msg && <div className={msg.bad ? "warn small" : "ok small"}>{msg.t}</div>}
    </div>
  );
}

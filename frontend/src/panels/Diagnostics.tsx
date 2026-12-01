import { useEffect, useState } from "react";
import type { EngineLog, FirewallStatus } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";

/**
 * Windows Firewall blokkeert vaak de UDP-pakketten van de HL2 naar de engine,
 * zeker met Tailscale of een andere VPN (die zet het netwerk op "Openbaar").
 * Laat dat zien en bied aan de regel toe te voegen (Windows vraagt om toestemming).
 */
export function FirewallBanner() {
  const engine = useEngine();
  const link = useSignal(engine.link);
  const [fw, setFw] = useState<FirewallStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = () => engine.firewallStatus().then(setFw).catch(() => setFw(null));
  useEffect(() => {
    if (link === "online") refresh();
  }, [link]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!fw?.supported) return null;
  const ok = fw.rulePresent === true && fw.ruleMatchesProgram !== false;
  if (ok) return null;

  return (
    <div className="banner row">
      <span>
        Windows Firewall heeft (nog) geen regel voor de engine. Zonder die regel komen de pakketten van de HL2
        niet binnen, vooral via Tailscale/VPN.
      </span>
      <span className="spacer" />
      {fw.canApply && (
        <button
          className="primary"
          onClick={async () => {
            const r = await engine.firewallAllow();
            setMsg(r?.message ?? null);
            refresh();
          }}
        >
          Regel toevoegen
        </button>
      )}
      {msg && <span className="dim">{msg}</span>}
    </div>
  );
}

/** Laatste regels van het engine-log, om te zien waarom verbinden mislukt. */
export function LogDialog({ onClose }: { onClose: () => void }) {
  const engine = useEngine();
  const [log, setLog] = useState<EngineLog | null>(null);
  const [filter, setFilter] = useState("connect|p1\\.|discovery|probe|error|warn|fail");
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    engine
      .engineLog(400)
      .then((l) => {
        setLog(l);
        setError(null);
      })
      .catch((e) => setError(String(e)));
  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  let re: RegExp | null = null;
  try {
    re = filter ? new RegExp(filter, "i") : null;
  } catch {
    re = null;
  }
  const lines = (log?.recentLines ?? []).filter((l) => !re || re.test(l));

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <strong>Engine-log</strong>
          <span className="dim">{log?.logPath}</span>
          <span className="spacer" />
          <button onClick={load}>Vernieuw</button>
          <button onClick={() => navigator.clipboard?.writeText(lines.join("\n"))}>Kopieer</button>
          <button onClick={onClose}>Sluit</button>
        </div>
        <label className="dim">
          filter
          <input value={filter} onChange={(e) => setFilter(e.target.value)} size={40} />
        </label>
        {error && <div className="error">{error}</div>}
        <pre className="log">{lines.join("\n") || "(geen regels)"}</pre>
      </div>
    </div>
  );
}

// Instellingen → Web: met één knop de Windows-firewall openzetten voor de hele suite.

import { useEffect, useState } from "react";
import { isTauri } from "../engine/client";

import { T } from "../i18n";

export interface SuiteFirewall {
  supported: boolean;
  programs: { id: string; state: "open" | "closed" | "blocked" }[];
  canceled: boolean;
}

/** Firewallstand van de suite (alleen in de desktop-app). open = regels toevoegen; Windows vraagt om toestemming. */
export async function suiteFirewall(open: boolean): Promise<SuiteFirewall> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<SuiteFirewall>(open ? "firewall_suite_open" : "firewall_suite_status");
}

/** Melding na de knop; null als alles openstaat. */
export const suiteFirewallProblem = (r: SuiteFirewall): string | null =>
  r.canceled
    ? T("Windows kreeg geen toestemming; er is niets veranderd.")
    : r.programs.some((p) => p.state !== "open")
      ? T("Niet alles staat open. Beheert je werk of een ander beveiligingsprogramma de firewall? Zet het dan daar open.")
      : null;

export function FirewallSection({ webPort }: { webPort: number }) {
  const [fw, setFw] = useState<SuiteFirewall | null>(null);
  const [busy, setBusy] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const go = async (open: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await suiteFirewall(open);
      setFw(r);
      if (open) setMsg(suiteFirewallProblem(r) ?? T("Klaar: alle programma's mogen door de firewall."));
    } catch (e) {
      setMsg(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (isTauri()) void go(false);
  }, []);

  if (!isTauri() || (fw && !fw.supported)) return null; // Linux: geen Windows-firewall

  const info: Record<string, [string, string]> = {
    engine: [T("BoltStation-engine"), T("HL2, webtoegang (poort {0}), TCI en CAT", webPort)],
    boltstation: ["BoltStation", T("WinKey voor andere pc's (poort 4545)")],
    not1mm: ["Not1MM-plus", T("multi-op (UDP 2239)")],
    renfield: ["Renfield-plus", T("stations (2239), monitor (8100) en N1MM (UDP 12060)")],
    boltcluster: ["BoltCluster", T("DX-cluster voor loggers (poort 7373)")],
    boltvoice: ["BoltVoice", T("webscherm (poort 8076)")],
  };
  const stand = { open: T("open"), closed: T("nog niet open"), blocked: T("geblokkeerd door Windows") };
  const allOpen = !!fw?.programs.length && fw.programs.every((p) => p.state === "open");

  return (
    <>
      <h3>{T("Windows-firewall")}</h3>
      <p className="dim">
        {T("Zet met één knop alle poorten open van de programma's van de suite op deze pc. Windows vraagt één keer om toestemming. Een poort is alleen bereikbaar als je de functie zelf aanzet, zoals de webtoegang hierboven. De contest-programma's zijn alleen bereikbaar vanaf je eigen netwerk en VPN.")}
      </p>
      {fw && (
        <table className="fw-table">
          <tbody>
            {fw.programs.map((p) => (
              <tr key={p.id}>
                <td>{info[p.id]?.[0] ?? p.id}</td>
                <td className="dim">{info[p.id]?.[1]}</td>
                <td className={p.state === "open" ? "ok" : "warn"}>{stand[p.state]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row wrap">
        <button className={fw && !allOpen ? "primary" : ""} disabled={busy || allOpen} onClick={() => void go(true)}>
          {allOpen ? T("alle poorten staan open") : T("alle poorten openzetten")}
        </button>
        <button className="ghost" disabled={busy} onClick={() => void go(false)}>
          {T("opnieuw controleren")}
        </button>
        {busy && <span className="dim">{T("bezig met de firewall…")}</span>}
        {msg && <span className="dim">{msg}</span>}
      </div>
    </>
  );
}

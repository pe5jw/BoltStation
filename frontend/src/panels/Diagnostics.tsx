import { useEffect, useState } from "react";
import { isTauri, shellEngineInfo, type EngineLog, type FirewallStatus, type ShellEngineInfo } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";

import { T } from "../i18n";
import { suiteFirewall, suiteFirewallProblem } from "./Firewall";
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

  const [busy, setBusy] = useState(false);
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
        {T("Windows Firewall heeft (nog) geen regel voor de engine. Zonder die regel komen de pakketten van de HL2 niet binnen, vooral via Tailscale/VPN.")}
      </span>
      <span className="spacer" />
      {fw.canApply && (
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              // in de app: meteen alle programma's van de suite (één keer toestemming)
              if (isTauri()) setMsg(suiteFirewallProblem(await suiteFirewall(true)));
              else setMsg((await engine.firewallAllow())?.message ?? null);
            } catch (e) {
              setMsg(String(e));
            } finally {
              setBusy(false);
            }
            refresh();
          }}
        >
          {isTauri() ? T("alle poorten openzetten") : T("Regel toevoegen")}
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
          <strong>{T("Engine-log")}</strong>
          <span className="dim">{log?.logPath}</span>
          <span className="spacer" />
          <button onClick={load}>{T("Vernieuw")}</button>
          <button onClick={() => navigator.clipboard?.writeText(lines.join("\n"))}>{T("Kopieer")}</button>
          <button onClick={onClose}>{T("Sluit")}</button>
        </div>
        <label className="dim">
          {T("filter")}
          <input value={filter} onChange={(e) => setFilter(e.target.value)} size={40} />
        </label>
        {error && <div className="error">{error}</div>}
        <pre className="log">{lines.join("\n") || T("(geen regels)")}</pre>
      </div>
    </div>
  );
}

const CRASH_SEEN = "boltstation.crashSeen";

/** Melding nadat de engine vanzelf stopte en BoltStation hem herstartte; blijft staan tot je hem sluit. */
export function EngineCrashBanner() {
  const engine = useEngine();
  const link = useSignal(engine.link);
  const [crash, setCrash] = useState<ShellEngineInfo["crash"]>(null);
  const settled = !crash || crash.radio !== null || crash.radioLost;

  useEffect(() => {
    if (!isTauri() || link !== "online") return;
    const look = () =>
      shellEngineInfo()
        .then((i) => setCrash(i?.crash && String(i.crash.at) !== localStorage.getItem(CRASH_SEEN) ? i.crash : null))
        .catch(() => {});
    void look();
    // opnieuw verbinden met de radio kan even duren
    const t = settled ? undefined : window.setInterval(look, 2000);
    return () => window.clearInterval(t);
  }, [link, settled]);

  if (!crash?.restarted || link !== "online") return null;
  const time = new Date(crash.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="banner col">
      <div className="row">
        <strong>{T("De engine stopte om {0} en is vanzelf herstart.", time)}</strong>
        <span>
          {crash.radio
            ? T("De radio is weer verbonden.")
            : crash.radioLost
              ? T("De radio is niet meer verbonden; klik op Verbind.")
              : T("Er wordt niets opnieuw uitgezonden.")}
        </span>
        {crash.log && <span className="dim">{T("Logbestand: {0}", crash.log)}</span>}
        <span className="spacer" />
        <button
          onClick={() => {
            localStorage.setItem(CRASH_SEEN, String(crash.at));
            setCrash(null);
          }}
        >
          {T("Sluiten")}
        </button>
      </div>
    </div>
  );
}

/**
 * Verschijnt als de app de engine niet bereikt. Laat zien wat er met het
 * engine-proces aan de hand is (draait niet, gestopt met code, poort bezet)
 * plus de laatste console-regels, en biedt een herstart.
 */
export function EngineDownBanner() {
  const engine = useEngine();
  const link = useSignal(engine.link);
  const reachError = useSignal(engine.reachError);
  const [info, setInfo] = useState<ShellEngineInfo | null>(null);
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(false);

  const down = link !== "online";
  useEffect(() => {
    setSince(down ? Date.now() : null);
  }, [down]);
  useEffect(() => {
    if (!down) return;
    const t = window.setInterval(() => {
      setNow(Date.now());
      shellEngineInfo().then(setInfo).catch(() => setInfo(null));
    }, 1000);
    return () => window.clearInterval(t);
  }, [down]);

  // De engine heeft bij de eerste start even nodig; pas na 5 s melden.
  if (!down || since === null || now - since < 5000) return null;

  let reason: string;
  if (info?.error) reason = info.error;
  else if (info?.managed && !info.running && info.crash && !info.crash.restarted)
    reason = T("De engine stopte meer dan drie keer binnen tien minuten en wordt niet meer vanzelf herstart.");
  else if (info?.managed && !info.running) {
    // De engine schrijft bij een fout eerst "StationEngine: <reden>".
    const why = info.consoleTail.find((l) => l.startsWith("StationEngine:"));
    reason = `De engine is gestopt${info.exitCode !== null ? ` (exit-code ${info.exitCode})` : ""}.${why ? ` ${why}` : ""}`;
  }
  else if (info?.portTakenByOther)
    reason = `Er draait al iets op ${info.baseUrl} (een andere engine?) en BoltStation krijgt er geen verbinding mee.`;
  else if (info?.managed && info.running)
    reason = `De engine draait, maar BoltStation krijgt geen verbinding met ${engine.baseUrl}.`;
  else reason = `Geen verbinding met de engine op ${engine.baseUrl}.`;

  return (
    <div className="banner col">
      <div className="row">
        <strong>{T("Engine niet bereikbaar.")}</strong>
        <span>{reason}</span>
        <span className="spacer" />
        {info && (
          <button onClick={() => shellEngineInfo(true).then(setInfo)}>{T("Engine herstarten")}</button>
        )}
        <button onClick={() => setOpen(!open)}>{open ? T("Minder") : T("Details")}</button>
      </div>
      {open && (
        <pre className="log small">
          {[
            `adres:        ${engine.baseUrl}`,
            `fout /api/state: ${reachError ?? "—"}`,
            `engine-binary: ${info?.binary ?? "—"}`,
            `door app gestart: ${info?.managed ?? "—"}   draait: ${info?.running ?? "—"}   exit-code: ${info?.exitCode ?? "—"}`,
            `poort al bezet bij start: ${info?.portTakenByOther ?? "—"}`,
            `console-log: ${info?.consoleLog ?? "—"}`,
            "",
            ...(info?.consoleTail ?? []),
          ].join("\n")}
        </pre>
      )}
    </div>
  );
}

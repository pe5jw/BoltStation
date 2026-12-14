import { useState } from "react";
import { fmtOffset, ntpSettings } from "../engine/clock";
import { useSignal } from "../engine/hooks";

import { T } from "../i18n";
// Instellingen → Hardware → Pc-klok.
// Status (afwijking via NTP + w32tm/timedatectl) zonder beheerrechten; instellen
// en bijzetten (Windows) via een script dat Windows eerst om toestemming laat vragen.

interface ClockStatus {
  platform: "windows" | "linux";
  offsetMs: number | null;
  offsetError: string | null;
  server: string;
  status: string;
  stripchart: string;
}

const isTauri = () => "__TAURI_INTERNALS__" in window;
const inv = async <T,>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export function PcClockPanel() {
  const ntp = useSignal(ntpSettings);
  const [st, setSt] = useState<ClockStatus | null>(null);
  const [busy, setBusy] = useState<"" | "status" | "setup" | "resync">("");
  const [interval, setIntervalS] = useState(3600);
  const [log, setLog] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const server = ntp.server || "pool.ntp.org";

  if (!isTauri()) return <p className="dim small">{T("Alleen in de BoltStation-app.")}</p>;

  const check = async () => {
    setBusy("status");
    setMsg(null);
    try {
      setSt(await inv<ClockStatus>("clock_status", { server }));
    } catch (e) {
      setMsg({ ok: false, text: String(e) });
    } finally {
      setBusy("");
    }
  };

  const elevated = async (kind: "setup" | "resync") => {
    setBusy(kind);
    setMsg(null);
    setLog("");
    try {
      const out = kind === "setup" ? await inv<string>("clock_setup", { server, intervalS: interval }) : await inv<string>("clock_resync");
      setLog(out);
      setMsg({ ok: true, text: kind === "setup" ? T("Windows-tijdservice ingesteld en de klok bijgezet.") : T("Klok bijgezet.") });
      setBusy("");
      await check();
    } catch (e) {
      setMsg({ ok: false, text: String(e) });
      setBusy("");
    }
  };

  const off = st?.offsetMs;
  const level = off == null ? "" : Math.abs(off) < 200 ? "ok" : Math.abs(off) < 1000 ? "dim" : "warn";
  const win = st ? st.platform === "windows" : navigator.userAgent.includes("Windows");

  return (
    <div className="pc-clock">
      <div className="row wrap">
        <button disabled={!!busy} onClick={() => void check()}>
          {busy === "status" ? T("meten…") : T("status controleren")}
        </button>
        {st && (
          <span className={`${level} small`}>
            {off != null ? T("pc-klok wijkt {0} af (+ = pc loopt achter; gemeten bij {1})", fmtOffset(off), st.server) : T("meten mislukt: {0}", st.offsetError)}
          </span>
        )}
      </div>

      {win ? (
        <div className="row wrap">
          <label className="row">
            <span className="dim">{T("synchroniseren")}</span>
            <select value={interval} onChange={(e) => setIntervalS(Number(e.target.value))}>
              <option value={900}>{T("elke 15 minuten")}</option>
              <option value={3600}>{T("elk uur")}</option>
              <option value={21600}>{T("elke 6 uur")}</option>
            </select>
          </label>
          <button
            disabled={!!busy}
            onClick={() => void elevated("setup")}
            title={T("Eenmalig: tijdservice automatisch laten starten, server {0}, interval instellen en de klok meteen bijzetten. Windows vraagt om toestemming.", server)}
          >
            {busy === "setup" ? T("bezig…") : T("Windows-tijd instellen")}
          </button>
          <button disabled={!!busy} onClick={() => void elevated("resync")} title={T("w32tm /resync /force (Windows vraagt om toestemming)")}>
            {busy === "resync" ? T("bezig…") : T("nu synchroniseren")}
          </button>
        </div>
      ) : (
        <p className="dim small">
          {T("Linux: zet de tijdsynchronisatie aan met")}{" "}<code>{T("sudo timedatectl set-ntp true")}</code>{T("; systemd-timesyncd houdt de klok daarna zelf bij.")}
        </p>
      )}

      {msg && <p className={msg.ok ? "ok small" : "warn small"}>{msg.text}</p>}
      {st?.status && (
        <details open>
          <summary className="small">{win ? T("w32tm /query /status") : T("timedatectl")}</summary>
          <pre className="clock-out">{st.status}</pre>
        </details>
      )}
      {st?.stripchart && (
        <details>
          <summary className="small">{T("w32tm /stripchart")}</summary>
          <pre className="clock-out">{st.stripchart}</pre>
        </details>
      )}
      {log && (
        <details>
          <summary className="small">{T("uitvoer van het script")}</summary>
          <pre className="clock-out">{log}</pre>
        </details>
      )}
      <p className="dim small">
        {T("Server:")}{" "}{server} {T("(Instellingen → Koppelingen → NTP). Windows vraagt bij instellen en synchroniseren om beheerderstoestemming; zonder klik gebeurt er niets. Een paar honderdsten tot tienden van een seconde is goed; WSPR en FT8 hebben ongeveer 1 seconde nodig.")}
      </p>
    </div>
  );
}

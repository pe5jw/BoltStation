import { lastCatMacro } from "../engine/catmacros";
import { useEffect, useState } from "react";
import { winkeyGet, winkeySet, winkeyStatus, type WinkeyConfig, type WinkeyStatus } from "../engine/winkey";
import { clockState, fmtOffset, ntpSettings, setNtpSettings, syncNow } from "../engine/clock";
import { useEngine, useSignal } from "../engine/hooks";
import { getLogSettings, hasLogStorage, type LogSettings, setLogSettings } from "../engine/logbook";

// Koppelingen met andere programma's op deze pc of in het eigen netwerk (LAN).
// Niets hiervan gebruikt internet. Alles staat standaard uit.
//  - CAT (Kenwood TS-2000 via TCP): N1MM+, Log4OM, WSJT-X, MMTTY… frequentie, mode, PTT
//  - TCI (WebSocket): CW-macro's, audio van/naar het programma (spraakgeheugen, RTTY/digi), spots
//  - N1MM-UDP: BoltStation stuurt gelogde QSO's en de radiostand als N1MM-berichten

interface SrvStatus {
  currentlyEnabled: boolean;
  currentPort: number;
  currentBindAddress: string;
  pendingEnabled: boolean;
  pendingPort: number;
  pendingBindAddress: string;
  clientCount: number;
  portAvailable: boolean;
  requiresRestart: boolean;
  error: string | null;
  currentAutoReport?: boolean;
  pendingAutoReport?: boolean;
}

function Server({ kind }: { kind: "cat" | "tci" }) {
  const engine = useEngine();
  const [st, setSt] = useState<SrvStatus | null>(null);
  const [port, setPort] = useState("");
  const [lan, setLan] = useState(false);
  const [auto, setAuto] = useState(false);
  const [msg, setMsg] = useState("");

  const load = () =>
    fetch(`${engine.baseUrl}/api/${kind}/status`)
      .then((r) => r.json())
      .then((s: SrvStatus) => {
        setSt(s);
        setPort(String(s.pendingPort));
        setLan(s.pendingBindAddress !== "127.0.0.1");
        setAuto(!!s.pendingAutoReport);
      })
      .catch((e) => setMsg(String(e)));
  useEffect(() => {
    void load();
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, kind]);

  const save = async (enabled: boolean, o: { lan?: boolean; auto?: boolean } = {}) => {
    const p = Number(port);
    if (!(p > 0 && p < 65536)) return setMsg("Ongeldige poort.");
    const useLan = o.lan ?? lan;
    const body: Record<string, unknown> = { enabled, bindAddress: useLan ? "0.0.0.0" : "127.0.0.1", port: p };
    if (kind === "cat") body.autoReport = o.auto ?? auto;
    const r = await fetch(`${engine.baseUrl}/api/${kind}/config`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const s = (await r.json().catch(() => null)) as SrvStatus | null;
    if (!r.ok || !s) return setMsg("Niet opgeslagen.");
    setSt(s);
    setMsg(s.requiresRestart ? "Opgeslagen. Wordt actief na herstart van de engine." : "Opgeslagen en actief.");
  };

  const restart = async () => {
    setMsg("Engine herstart…");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("engine_restart");
      setMsg("Engine herstart.");
    } catch (e) {
      setMsg(String(e));
    }
  };

  if (!st) return <p className="dim small">{msg || "laden…"}</p>;
  const running = st.currentlyEnabled;
  return (
    <div className="agc-custom">
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={st.pendingEnabled} onChange={(e) => void save(e.target.checked)} />
          aan
        </label>
        <span className="dim">poort</span>
        <input className="link-port" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} onBlur={() => void save(st.pendingEnabled)} />
        <label className="row" title="Uit = alleen programma's op deze pc. Aan = ook andere pc's in je eigen netwerk (bv. een N1MM-node op een tweede pc).">
          <input
            type="checkbox"
            checked={lan}
            onChange={(e) => {
              setLan(e.target.checked);
              void save(st.pendingEnabled, { lan: e.target.checked });
            }}
          />
          ook bereikbaar vanaf het LAN
        </label>
        {kind === "cat" && (
          <label className="row" title="Stuurt frequentiewijzigingen uit zichzelf (AI1), voor programma's die daarom vragen">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => {
                setAuto(e.target.checked);
                void save(st.pendingEnabled, { auto: e.target.checked });
              }}
            />
            auto-report
          </label>
        )}
      </div>
      <div className="row wrap small">
        <span className={running ? "ok" : "dim"}>
          {running ? `actief op ${st.currentBindAddress}:${st.currentPort} · ${st.clientCount} verbonden` : "niet actief"}
        </span>
        {!st.portAvailable && st.pendingEnabled && <span className="error">poort bezet</span>}
        {st.error && <span className="error">{st.error}</span>}
        {st.requiresRestart && (
          <button onClick={() => void restart()} title="Engine herstarten om de nieuwe instelling te gebruiken (verbinding met de radio wordt even verbroken)">
            engine herstarten
          </button>
        )}
        {msg && <span className="dim">{msg}</span>}
      </div>
    </div>
  );
}

function N1mmUdp() {
  const [s, setS] = useState<LogSettings | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (hasLogStorage()) getLogSettings().then(setS).catch((e) => setMsg(String(e)));
  }, []);
  if (!hasLogStorage()) return <p className="dim small">Alleen in de BoltStation-app.</p>;
  if (!s) return <p className="dim small">{msg || "laden…"}</p>;
  const n = s.n1mm ?? { enabled: false, target: "127.0.0.1:12060", station: "" };
  const save = (patch: Partial<typeof n>) => {
    const next = { ...s, n1mm: { ...n, ...patch } };
    setS(next);
    setLogSettings(next)
      .then(() => setMsg("Opgeslagen."))
      .catch((e) => setMsg(String(e)));
  };
  return (
    <div className="agc-custom">
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={n.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
          aan
        </label>
        <span className="dim">naar</span>
        <input
          className="link-target"
          defaultValue={n.target}
          title="ip:poort. 127.0.0.1:12060 = deze pc. Voor het hele LAN een broadcast-adres, bv. 192.168.2.255:12060"
          onBlur={(e) => save({ target: e.target.value.trim() })}
        />
        <span className="dim">stationsnaam</span>
        <input className="link-target" defaultValue={n.station ?? ""} placeholder="bv. RUN1" onBlur={(e) => save({ station: e.target.value.trim() })} />
      </div>
      <p className="dim small">
        Stuurt bij elke gelogde QSO een N1MM-&lt;contactinfo&gt;-bericht en elke paar seconden de radiostand (&lt;RadioInfo&gt;). Voor scoreborden,
        Log4OM, versterker- en antenneschakelaars die N1MM-berichten lezen. {msg}
      </p>
    </div>
  );
}

interface WsjtxStatus {
  listening: boolean;
  address: string;
  error: string | null;
  lastMessageMs: number;
  clientId: string;
  mode: string;
  dialHz: number;
  qsos: number;
}

function Wsjtx() {
  const [s, setS] = useState<LogSettings | null>(null);
  const [st, setSt] = useState<WsjtxStatus | null>(null);
  const [port, setPort] = useState("2237");
  useEffect(() => {
    if (!hasLogStorage()) return;
    getLogSettings().then((x) => {
      setS(x);
      setPort(String(x.wsjtx?.port ?? 2237));
    });
    const tick = async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      setSt(await invoke<WsjtxStatus>("wsjtx_status"));
    };
    void tick();
    const t = window.setInterval(() => void tick(), 1500);
    return () => window.clearInterval(t);
  }, []);
  if (!hasLogStorage()) return <p className="dim small">Alleen in de BoltStation-app.</p>;
  if (!s) return <p className="dim small">laden…</p>;
  const w = s.wsjtx ?? { enabled: false, port: 2237 };
  const save = async (patch: Partial<typeof w>) => {
    const next = { ...s, wsjtx: { ...w, ...patch } };
    setS(next);
    await setLogSettings(next);
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("wsjtx_apply");
  };
  const alive = st && st.lastMessageMs > 0 && Date.now() - st.lastMessageMs < 20000;
  return (
    <div className="agc-custom">
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={w.enabled} onChange={(e) => void save({ enabled: e.target.checked })} />
          aan
        </label>
        <span className="dim">UDP-poort</span>
        <input
          className="link-port"
          value={port}
          onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
          onBlur={() => Number(port) > 0 && Number(port) < 65536 && void save({ port: Number(port) })}
        />
      </div>
      <div className="row wrap small">
        {st?.error ? (
          <span className="error">{st.error}</span>
        ) : st?.listening ? (
          <span className="ok">luistert op {st.address}</span>
        ) : (
          <span className="dim">niet actief</span>
        )}
        {alive ? (
          <span className="ok">
            WSJT-X verbonden ({st!.clientId}
            {st!.mode ? ` · ${st!.mode}` : ""}
            {st!.dialHz ? ` · ${(st!.dialHz / 1e6).toFixed(3)} MHz` : ""})
          </span>
        ) : (
          w.enabled && <span className="dim">nog niets van WSJT-X ontvangen</span>
        )}
        {!!st?.qsos && <span className="dim">{st.qsos} QSO's overgenomen</span>}
      </div>
      <p className="dim small">
        Elke QSO die je in WSJT-X logt (FT8, FT4, JTTY, …) komt vanzelf in het actieve BoltStation-log, ook in contest mode (met dupe-controle).
        Makkelijkst: start WSJT-X vanuit <b>Decoder → FT8/FT4</b>; BoltStation zet dan zelf TCI (radio én audio), PTT, roepnaam, locator en deze
        UDP-poort in WSJT-X. Zelf instellen kan ook: <b>Settings → Radio</b> → Rig "TCI Client RX1", TCI-server 127.0.0.1 met de TCI-poort hierboven,
        PTT via CAT, mode Data/Pkt; <b>Settings → Audio</b> → "TCI audio"; <b>Settings → Reporting → UDP Server</b> 127.0.0.1, poort {w.port}.
        Luistert er al een ander programma op deze poort (JTAlert, GridTracker), kies dan in WSJT-X een tweede poort of laat dat programma doorsturen.
      </p>
    </div>
  );
}

function Ntp() {
  const s = useSignal(ntpSettings);
  const c = useSignal(clockState);
  const [server, setServer] = useState(s.server);
  const [busy, setBusy] = useState(false);
  const measure = async () => {
    setBusy(true);
    await syncNow();
    setBusy(false);
  };
  return (
    <div className="agc-custom">
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={s.enabled} onChange={(e) => setNtpSettings({ enabled: e.target.checked })} />
          aan
        </label>
        <span className="dim">tijdserver</span>
        <input
          style={{ width: "14em" }}
          value={server}
          onChange={(e) => setServer(e.target.value.trim())}
          onBlur={() => server && server !== s.server && setNtpSettings({ server })}
          onKeyDown={(e) => e.key === "Enter" && server && setNtpSettings({ server })}
        />
        <button className="ghost" disabled={busy || !s.enabled} onClick={measure}>
          {busy ? "meten…" : "nu meten"}
        </button>
      </div>
      <div className="row wrap small">
        {!s.enabled ? (
          <span className="dim">uit</span>
        ) : !c ? (
          <span className="dim">nog niet gemeten</span>
        ) : c.error ? (
          <span className="error">{c.error}</span>
        ) : (
          <span className={Math.abs(c.offsetMs) > 1000 ? "error" : "ok"}>
            pc-klok {fmtOffset(c.offsetMs)} (looptijd {Math.round(c.rttMs)} ms, {c.server}) · gemeten {new Date(c.atMs).toLocaleTimeString()}
          </span>
        )}
      </div>
      <p className="dim small">
        <b>Let op: dit is netwerkverkeer.</b> Aan = bij het starten en elke 15 minuten een klein tijdverzoek (NTP, UDP-poort 123) naar
        deze server; er gaat verder niets mee. Met <b>pool.ntp.org</b> gaat dat over internet; vul je het adres van je eigen router of NAS
        in (als die NTP aanbiedt), dan blijft het in huis. De klok van de pc wordt niet verzet (daar zijn beheerrechten voor nodig):
        BoltStation rekent de afwijking zelf door voor WSPR-zenden en de WSPR-decoder.
      </p>
    </div>
  );
}

function Winkey() {
  const [c, setC] = useState<WinkeyConfig | null>(null);
  const [port, setPort] = useState("");
  const [st, setSt] = useState<WinkeyStatus | null>(null);
  useEffect(() => {
    winkeyGet().then((x) => {
      setC(x);
      setPort(String(x.port));
    });
    const t = window.setInterval(() => void winkeyStatus().then(setSt), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (!c) return null;
  const save = (p: Partial<WinkeyConfig>) => {
    const n = { ...c, ...p };
    setC(n);
    void winkeySet(n);
  };
  return (
    <div className="agc-custom">
      <div className="row wrap">
        <label className="row">
          <input type="checkbox" checked={c.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> aan
        </label>
        <span className="dim">TCP-poort</span>
        <input
          style={{ width: "5em" }}
          value={port}
          onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
          onBlur={() => {
            const p = Number(port);
            if (p > 0 && p < 65536 && p !== c.port) save({ port: p });
          }}
        />
        <label className="row">
          <input type="checkbox" checked={c.lan} onChange={(e) => save({ lan: e.target.checked })} /> ook bereikbaar vanaf het LAN
        </label>
      </div>
      <div className="row wrap small">
        {!c.enabled ? (
          <span className="dim">uit</span>
        ) : st?.error ? (
          <span className="error">{st.error}</span>
        ) : st?.listening ? (
          <span className="ok">
            luistert op {st.address}
            {st.client ? ` · verbonden: ${st.client}${st.hostOpen ? " (host-mode)" : ""} · ${st.wpm} wpm · ${st.sent}× ${st.mode || "gezonden"}` : " · nog geen logger verbonden"}
          </span>
        ) : (
          <span className="dim">starten…</span>
        )}
      </div>
      <p className="dim small">
        Gedraagt zich als een K1EL Winkeyer 3.1. De logger (N1MM, DXLog, Win-Test …) stel je in op een COM-poort met protocol
        <b> Winkeyer</b>; die COM-poort koppel je zelf aan deze TCP-poort, bv. met com0com + com2tcp of HW VSP3 (adres 127.0.0.1 of het
        adres van deze pc). Radio op <b>CW</b>: de tekst gaat als CW via de engine (break-in, sidetone van de engine). Radio op
        <b>DIGL/DIGU</b>: de tekst gaat als RTTY via de RTTY-zender van BoltStation (instellingen uit het Decoder-venster). Snelheid,
        &gt;&gt;&gt;/&lt;&lt;&lt; in macro's en Esc (stoppen) werken; PTT regelt de engine zelf, zet PTT via de Winkeyer in de logger uit.
      </p>
    </div>
  );
}

export function LinksPanel() {
  return (
    <div className="panel-body">
      <p className="dim small">
        Koppelingen met programma's op deze pc of in je eigen netwerk. Alles staat standaard uit; alleen de tijdcontrole (NTP) kan, als je dat kiest, naar internet.
      </p>
      <h3>CAT (Kenwood TS-2000 via TCP)</h3>
      <p className="dim small">
        Voor N1MM+, Log4OM, WSJT-X, MMTTY en de meeste loggers: frequentie, mode en zenden/ontvangen. In N1MM+: radio <b>TS-2000</b>, poort{" "}
        <b>TCP</b>, adres 127.0.0.1 en de poort hieronder.
      </p>
      <Server kind="cat" />
      <CatMacros />
      <h3>TCI</h3>
      <p className="dim small">
        Uitgebreidere koppeling (WebSocket): CW-macro's van het programma worden door de HL2 geseind, en audio gaat via TCI van en naar het programma —
        zo kunnen een spraakgeheugen (DVK) en RTTY/digi-programma's zenden zonder extra geluidskabels. Voor programma's met TCI-ondersteuning.
      </p>
      <Server kind="tci" />
      <h3>Winkeyer (TCP) · CW en RTTY voor loggers</h3>
      <Winkey />
      <h3>WSJT-X (FT8, FT4, JTTY…)</h3>
      <Wsjtx />
      <h3>N1MM-berichten (UDP)</h3>
      <N1mmUdp />
      <h3>Tijd (NTP) · netwerk</h3>
      <Ntp />
    </div>
  );
}

/** Uitleg en stand van de macro-commando's via CAT (engine-patch 13). */
function CatMacros() {
  const last = useSignal(lastCatMacro);
  return (
    <details className="cat-macros">
      <summary>Macro's starten via CAT (spraakgeheugen, CW, RTTY)</summary>
      <p className="dim small">
        Externe software kan via deze CAT-poort de macro's van BoltStation starten. In N1MM+ zet je ze in een F-toets met{" "}
        <code>{"{CAT1ASC PB1;}"}</code>; ook voor Not1MM, scripts of een Stream Deck.
      </p>
      <table className="small cat-table">
        <tbody>
          <tr><td><code>PB1;</code> … <code>PB8;</code></td><td>spraakgeheugen F1…F8 uitzenden (<code>PB0;</code> = stoppen)</td></tr>
          <tr><td><code>KY tekst;</code></td><td>tekst in CW seinen (Kenwood-stijl)</td></tr>
          <tr><td><code>BSDV3;</code></td><td>spraakgeheugen F3 (<code>BSDV0;</code> = stoppen)</td></tr>
          <tr><td><code>BSCM2;</code></td><td>CW-macro 2 uit het CW-venster (met roepnamen ingevuld)</td></tr>
          <tr><td><code>BSCWtekst;</code></td><td>tekst in CW</td></tr>
          <tr><td><code>BSRM1;</code></td><td>RTTY-macro 1 uit het Decoder-venster</td></tr>
          <tr><td><code>BSRTtekst;</code></td><td>tekst in RTTY</td></tr>
          <tr><td><code>BSST;</code></td><td>alles stoppen en terug naar ontvangst (ook voor Esc)</td></tr>
        </tbody>
      </table>
      <p className="dim small">
        Zonder CAT kan het ook over HTTP: <code>POST http://127.0.0.1:4040/api/boltstation/macros</code> (4040 = de engine-poort) met{" "}
        <code>{`{"kind":"dvk","arg":"1"}`}</code> (soorten: dvk, cw, cwmacro, rtty, rttymacro, stop). De macro's worden uitgevoerd zolang
        BoltStation draait (ook in de tray).
      </p>
      {last && (
        <p className={last.ok ? "ok small" : "warn small"}>
          laatste: {last.m.kind} {last.m.arg} om {new Date(last.m.atMs).toLocaleTimeString()} {last.ok ? "✓" : `— ${last.note}`}
        </p>
      )}
    </details>
  );
}

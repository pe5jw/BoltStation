import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { EngineClient, isBundledPage, resolveEngineUrl, shellEngineReady } from "./engine/client";
import { needsWebCode, webLogin } from "./engine/webaccess";
import { setDvkBase } from "./engine/dvk";
import { EngineContext } from "./engine/hooks";
import { Zoom } from "./ui/Zoom";
import { MENU, PANELS, openPanel, type PanelId } from "./ui/windows";
import { Trx } from "./panels/Trx";
import { Placeholder } from "./panels/Placeholder";
import { CwPanel } from "./panels/Cw";
import { DigitalPanel } from "./panels/Digital";
import { LogPanel } from "./panels/Log";
import { BandmapPanel } from "./panels/Bandmap";
import { HardwarePanel } from "./panels/Hardware";
import { MemoryPanel } from "./panels/Memory";
import { DspPanel, SettingsPanel } from "./panels/Settings";
import { AudioPanel } from "./panels/Audio";
import { startMidi } from "./midi/execute";
import { startN1mmRadioInfo, startWsjtxImport } from "./engine/logbook";
import { startClockSync } from "./engine/clock";
import { startCwKeySync } from "./engine/cwkey";
import { startCatMacros } from "./engine/catmacros";
import { startDigCenter } from "./engine/centerview";
import { startWinkeyRtty } from "./engine/winkey";
import { wsjtxAutoStart } from "./engine/wsjtx";
import { bandplanFirstRun } from "./engine/bandplan";
import { installGlobalFkeys } from "./engine/fkeys";
import { installCloseAsk } from "./ui/CloseAsk";
import { installAppearanceSync, T } from "./i18n";
import { APP_VERSION } from "./version";
import "./styles.css";

const panel = (new URLSearchParams(location.search).get("panel") ?? "trx") as PanelId;
const meta = PANELS.find((p) => p.id === panel) ?? PANELS[0];
installAppearanceSync();
if (panel === "trx") installCloseAsk();

/** Menubalk. */
function MenuButtons({ panel }: { panel: PanelId }) {
  return (
    <>
      {PANELS.filter((p) => p.id !== panel && MENU.includes(p.id)).map((p) => (
        <button key={p.id} className="ghost" onClick={() => openPanel(p.id)}>
          {T(p.title)}
        </button>
      ))}
    </>
  );
}

/** Toegangscode invoeren (alleen in een browser, als de code is ingesteld). */
function CodeGate({ baseUrl }: { baseUrl: string }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="splash">
      <span className="brand">{T("⚡ BoltStation")}{" "}<span className="version">v{APP_VERSION}</span></span>
      <form
        className="code-gate"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const m = await webLogin(baseUrl, code);
          setBusy(false);
          if (m) setErr(m);
          else location.reload();
        }}
      >
        <label>
          {T("Toegangscode")}
          <input type="password" autoFocus value={code} onChange={(e) => setCode(e.target.value)} autoComplete="current-password" />
        </label>
        <button type="submit" disabled={busy || !code}>
          {T("verder")}
        </button>
        {err && <span className="err">{err}</span>}
      </form>
    </div>
  );
}

function App() {
  const [engine, setEngine] = useState<EngineClient | null>(null);
  const [shellError, setShellError] = useState<string | null>(null);
  const [starting, setStarting] = useState(isBundledPage());
  const [codeFor, setCodeFor] = useState<string | null>(null);

  useEffect(() => {
    let client: EngineClient | null = null;
    let cancelled = false;
    (async () => {
      if (isBundledPage()) {
        // Eerst wachten op de engine; serveert die de interface, dan daarheen.
        const r = await shellEngineReady(60_000).catch(() => ({ ready: false, uiUrl: null, uiVersion: "" }));
        if (r.uiUrl) {
          // v = installatieversie: na een update laadt de webview de nieuwe index.html
          const target = new URL(r.uiUrl);
          new URLSearchParams(location.search).forEach((v, k) => target.searchParams.set(k, v));
          target.searchParams.set("v", r.uiVersion);
          location.replace(target.href);
          return;
        }
      }
      if (cancelled) return;
      setStarting(false);
      const { url, error } = await resolveEngineUrl();
      // browser via webtoegang: eerst de toegangscode, als die is ingesteld
      if (await needsWebCode(url)) {
        if (!cancelled) setCodeFor(url);
        return;
      }
      setShellError(error ?? null);
      client = new EngineClient(url);
      setDvkBase(url);
      client.start();
      setEngine(client);
      const selftest = new URLSearchParams(location.search).get("selftest");
      if (panel === "trx" && selftest === "1") void runSelftest();
      if (panel === "trx" && selftest === "midi") void runMidiSelftest(url);
      if (panel === "trx" && selftest === "ptt") void runPttSelftest(url);
      // F-toetsen in elk venster; Log en Decoder (CW/RTTY/PSK31) hebben hun eigen afhandeling
      if (panel !== "log" && panel !== "cw" && panel !== "digital") installGlobalFkeys(client);
      // MIDI-acties alleen in het TRX-venster uitvoeren (anders dubbel)
      if (panel === "trx") {
        void startMidi(client);
        startN1mmRadioInfo(client);
        startWsjtxImport();
        startClockSync();
        startCwKeySync(client);
        startDigCenter(client);
        void startWinkeyRtty(client);
        startCatMacros(client);
        // eenmalig: modebeperking van het bandplan eruit (bandgrenzen blijven)
        let bpDone = false;
        const bpClient = client;
        bpClient.state.subscribe(() => {
          if (!bpDone && bpClient.state.get()?.status === "Connected") {
            bpDone = true;
            void bandplanFirstRun(bpClient);
            // WSJT-X op de achtergrond, als dat is ingesteld (Decoder → FT8/FT4)
            void wsjtxAutoStart(bpClient);
          }
        });
        // Naar CW of DIGL/DIGU geschakeld: Decoder-venster openen (alleen bij de overgang)
        let wasCw: boolean | null = null;
        let wasDig: boolean | null = null;
        const c = client;
        c.state.subscribe(() => {
          const st = c.state.get();
          if (!st || st.status !== "Connected") return;
          const cw = st.mode === "CWU" || st.mode === "CWL";
          const dig = st.mode === "DIGU" || st.mode === "DIGL";
          if (cw && wasCw === false) void openPanel("digital");
          if (dig && wasDig === false) void openPanel("digital");
          wasCw = cw;
          wasDig = dig;
        });
      }
    })();
    return () => {
      cancelled = true;
      client?.stop();
    };
  }, []);

  if (codeFor) return <CodeGate baseUrl={codeFor} />;
  if (starting && !engine) {
    return (
      <div className="splash">
        <span className="brand">{T("⚡ BoltStation")}{" "}<span className="version">v{APP_VERSION}</span></span>
        <span className="dim">{T("engine starten…")}</span>
      </div>
    );
  }
  if (!engine) return null;

  return (
    <EngineContext.Provider value={engine}>
      <Zoom panel={panel} base={[meta.w, meta.h]}>
        <header className="bar">
          <span className="brand">{T("⚡ BoltStation")}{" "}<span className="version">v{APP_VERSION}</span></span>
          <span className="dim">{T(meta.title)}</span>
          <span className="spacer" />
          <MenuButtons panel={panel} />
        </header>
        {shellError && <div className="banner">{shellError}</div>}
        <main>
          {panel === "trx" ? (
            <Trx />
          ) : panel === "settings" ? (
            <SettingsPanel />
          ) : panel === "audio" ? (
            <AudioPanel />
          ) : panel === "digital" ? (
            <DigitalPanel />
          ) : panel === "log" ? (
            <LogPanel />
          ) : panel === "bandmap" ? (
            <BandmapPanel />
          ) : panel === "cw" ? (
            <CwPanel />
          ) : panel === "memory" ? (
            <MemoryPanel />
          ) : panel === "hardware" ? (
            <HardwarePanel />
          ) : panel === "dsp" ? (
            <DspPanel />
          ) : (
            <Placeholder panel={panel} />
          )}
        </main>
      </Zoom>
    </EngineContext.Provider>
  );
}

/** CI-zelftest: vensters openen via dezelfde weg als de menuknoppen. */
async function runSelftest() {
  const { invoke } = await import("@tauri-apps/api/core");
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let note = `origin=${location.origin}`;
  try {
    await wait(3000);
    await openPanel("audio");
    await openPanel("dsp");
    await wait(4000);
    // rechten: deze gaven "not allowed by ACL" vanaf de pagina van de engine
    await invoke("dvk_operator");
    await invoke("firewall_suite_status");
    note += " opdrachten=ok";
  } catch (e) {
    note += ` fout=${e}`;
  }
  await invoke("selftest_done", { note });
}

/**
 * MIDI-zelftest (alleen met BOLTSTATION_SELFTEST=midi): leert twee koppelingen.
 * Synchroniseert met het testscript via /__mark op de (nep-)engine.
 */
async function runMidiSelftest(engineUrl: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const mark = (m: string) => fetch(`${engineUrl}/__mark?${m}`).catch(() => {});
  await wait(2000);
  const st = await invoke("midi_status").catch((e) => `fout ${e}`);
  await mark(`status=${encodeURIComponent(JSON.stringify(st))}`);
  const { listen } = await import("@tauri-apps/api/event");
  await listen("midi-learn", (e) => void mark(`learn=${encodeURIComponent(JSON.stringify(e.payload))}`));
  await listen("midi-message", (e) => void mark(`msg=${encodeURIComponent(JSON.stringify(e.payload))}`));
  await invoke("midi_learn", { action: "band.20", turn: false });
  await mark("learn-button");
  await wait(5000);
  await invoke("midi_learn", { action: "af", turn: true });
  await mark("learn-turn");
  await wait(9000);
  await mark("actions");
  await wait(6000);
  await invoke("selftest_done", { note: T("midi") });
}

/** PTT-zelftest (BOLTSTATION_SELFTEST=ptt): modus wisselen terwijl de app draait. */
async function runPttSelftest(engineUrl: string) {
  const { invoke } = await import("@tauri-apps/api/core");
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const mark = (m: string) => fetch(`${engineUrl}/__mark?${m}`).catch(() => {});
  await wait(2000);
  await mark("toggle-phase");
  await wait(4000);
  const cfg = await invoke<Record<string, unknown>>("midi_config");
  // omzetten naar de andere modus, zoals het keuzemenu in Instellingen
  await invoke("midi_set_config", { config: { ...cfg, pttMode: cfg.pttMode === "hold" ? "toggle" : "hold" } });
  await mark("hold-phase");
  await wait(4000);
  await invoke("selftest_done", { note: T("ptt") });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

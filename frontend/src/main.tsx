import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { EngineClient, isBundledPage, resolveEngineUrl, shellEngineReady } from "./engine/client";
import { EngineContext, useEngine, useSignal } from "./engine/hooks";
import { Zoom } from "./ui/Zoom";
import { MENU, PANELS, openPanel, type PanelId } from "./ui/windows";
import { Trx } from "./panels/Trx";
import { Placeholder } from "./panels/Placeholder";
import { CwPanel } from "./panels/Cw";
import { DigitalPanel } from "./panels/Digital";
import { LogPanel } from "./panels/Log";
import { HardwarePanel } from "./panels/Hardware";
import { MemoryPanel } from "./panels/Memory";
import { DspPanel, SettingsPanel } from "./panels/Settings";
import { AudioPanel } from "./panels/Audio";
import { startMidi } from "./midi/execute";
import { startN1mmRadioInfo, startWsjtxImport } from "./engine/logbook";
import { startClockSync } from "./engine/clock";
import { startCwKeySync } from "./engine/cwkey";
import { startWinkeyRtty } from "./engine/winkey";
import { digSub } from "./engine/digmode";
import { bandplanFirstRun } from "./engine/bandplan";
import { installGlobalFkeys } from "./engine/fkeys";
import "./styles.css";

const panel = (new URLSearchParams(location.search).get("panel") ?? "trx") as PanelId;
const meta = PANELS.find((p) => p.id === panel) ?? PANELS[0];

/** Menubalk. CW verschijnt alleen als de radio op CW staat. */
function MenuButtons({ panel }: { panel: PanelId }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const isCw = state?.mode === "CWU" || state?.mode === "CWL";
  return (
    <>
      {PANELS.filter((p) => p.id !== panel && MENU.includes(p.id) && (p.id !== "cw" || isCw)).map((p) => (
        <button key={p.id} className={p.id === "cw" ? "ghost menu-pop" : "ghost"} onClick={() => openPanel(p.id)}>
          {p.title}
        </button>
      ))}
    </>
  );
}

function App() {
  const [engine, setEngine] = useState<EngineClient | null>(null);
  const [shellError, setShellError] = useState<string | null>(null);
  const [starting, setStarting] = useState(isBundledPage());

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
      setShellError(error ?? null);
      client = new EngineClient(url);
      client.start();
      setEngine(client);
      const selftest = new URLSearchParams(location.search).get("selftest");
      if (panel === "trx" && selftest === "1") void runSelftest();
      if (panel === "trx" && selftest === "midi") void runMidiSelftest(url);
      if (panel === "trx" && selftest === "ptt") void runPttSelftest(url);
      // F-toetsen in elk venster; Log, CW en Digitaal hebben hun eigen afhandeling
      if (panel !== "log" && panel !== "cw" && panel !== "digital") installGlobalFkeys(client);
      // MIDI-acties alleen in het TRX-venster uitvoeren (anders dubbel)
      if (panel === "trx") {
        void startMidi(client);
        startN1mmRadioInfo(client);
        startWsjtxImport();
        startClockSync();
        startCwKeySync(client);
        void startWinkeyRtty(client);
        // eenmalig: modebeperking van het bandplan eruit (bandgrenzen blijven)
        let bpDone = false;
        const bpClient = client;
        bpClient.state.subscribe(() => {
          if (!bpDone && bpClient.state.get()?.status === "Connected") {
            bpDone = true;
            void bandplanFirstRun(bpClient);
          }
        });
        // Naar CW geschakeld: CW-venster openen (alleen bij de overgang, niet steeds opnieuw)
        // Naar CW of DIGL/DIGU geschakeld: CW- of Digitaal-venster openen (alleen bij de overgang)
        let wasCw: boolean | null = null;
        let wasDig: boolean | null = null;
        const c = client;
        c.state.subscribe(() => {
          const st = c.state.get();
          if (!st || st.status !== "Connected") return;
          const cw = st.mode === "CWU" || st.mode === "CWL";
          const dig = st.mode === "DIGU" || st.mode === "DIGL";
          if (cw && wasCw === false) void openPanel("cw");
          if (dig && wasDig === false && digSub.get() !== "ft8" && digSub.get() !== "ft4") void openPanel("digital");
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

  if (starting && !engine) {
    return (
      <div className="splash">
        <span className="brand">⚡ BoltStation</span>
        <span className="dim">engine starten…</span>
      </div>
    );
  }
  if (!engine) return null;

  return (
    <EngineContext.Provider value={engine}>
      <Zoom panel={panel} base={[meta.w, meta.h]}>
        <header className="bar">
          <span className="brand">⚡ BoltStation</span>
          <span className="dim">{meta.title}</span>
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
  await invoke("selftest_done", { note: "midi" });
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
  await invoke("selftest_done", { note: "ptt" });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

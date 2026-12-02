import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { EngineClient, isBundledPage, resolveEngineUrl, shellEngineReady } from "./engine/client";
import { EngineContext } from "./engine/hooks";
import { Zoom } from "./ui/Zoom";
import { PANELS, openPanel, type PanelId } from "./ui/windows";
import { Trx } from "./panels/Trx";
import { Placeholder } from "./panels/Placeholder";
import { AgcControls } from "./panels/Agc";
import { AudioPanel } from "./panels/Audio";
import "./styles.css";

const panel = (new URLSearchParams(location.search).get("panel") ?? "trx") as PanelId;
const meta = PANELS.find((p) => p.id === panel) ?? PANELS[0];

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
        const r = await shellEngineReady(60_000).catch(() => ({ ready: false, uiUrl: null }));
        if (r.uiUrl) {
          location.replace(r.uiUrl + location.search);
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
      if (panel === "trx" && new URLSearchParams(location.search).get("selftest") === "1") void runSelftest();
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
          {PANELS.filter((p) => p.id !== panel).map((p) => (
            <button key={p.id} className="ghost" onClick={() => openPanel(p.id)}>
              {p.title}
            </button>
          ))}
        </header>
        {shellError && <div className="banner">{shellError}</div>}
        <main>
          {panel === "trx" ? (
            <Trx />
          ) : panel === "audio" ? (
            <AudioPanel />
          ) : panel === "dsp" ? (
            <div className="panel-body">
              <h3>AGC</h3>
              <AgcControls full />
              <h3>Verder</h3>
              <Placeholder panel={panel} />
            </div>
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

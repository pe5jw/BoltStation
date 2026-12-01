import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { EngineClient, resolveEngineUrl } from "./engine/client";
import { EngineContext } from "./engine/hooks";
import { Zoom } from "./ui/Zoom";
import { PANELS, openPanel, type PanelId } from "./ui/windows";
import { Trx } from "./panels/Trx";
import { Placeholder } from "./panels/Placeholder";
import "./styles.css";

const panel = (new URLSearchParams(location.search).get("panel") ?? "trx") as PanelId;
const meta = PANELS.find((p) => p.id === panel) ?? PANELS[0];

function App() {
  const [engine, setEngine] = useState<EngineClient | null>(null);
  const [shellError, setShellError] = useState<string | null>(null);

  useEffect(() => {
    let client: EngineClient | null = null;
    resolveEngineUrl().then(({ url, error }) => {
      setShellError(error ?? null);
      client = new EngineClient(url);
      client.start();
      setEngine(client);
    });
    return () => client?.stop();
  }, []);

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
        <main>{panel === "trx" ? <Trx /> : <Placeholder panel={panel} />}</main>
      </Zoom>
    </EngineContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

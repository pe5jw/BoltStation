// Instellingen → Web: BoltStation in een browser op je LAN (tablet, laptop, telefoon).

import { useEffect, useState } from "react";
import { isTauri } from "../engine/client";

interface WebConfig {
  enabled: boolean;
  httpsPort: number;
  code: string;
}
interface WebStatus {
  config: WebConfig;
  urls: string[];
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export function WebPanel() {
  const [st, setSt] = useState<WebStatus | null>(null);
  const [draft, setDraft] = useState<WebConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauri()) return;
    void call<WebStatus>("web_config").then((s) => {
      setSt(s);
      setDraft(s.config);
    });
  }, []);

  if (!isTauri()) {
    return (
      <div className="web-panel">
        <p>Je gebruikt BoltStation nu via de webtoegang. Deze instelling verander je in de desktop-app op de pc met de radio.</p>
      </div>
    );
  }
  if (!st || !draft) return <p className="dim">laden…</p>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(st.config);

  const apply = async (c: WebConfig) => {
    setBusy(true);
    setMsg(null);
    try {
      const s = await call<WebStatus>("web_config_set", { config: c });
      setSt(s);
      setDraft(s.config);
      setMsg("Opgeslagen. De engine is opnieuw gestart.");
    } catch (e) {
      setMsg(`Mislukt: ${e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="web-panel">
      <p className="dim">
        Met webtoegang opent de engine een HTTPS-poort op je LAN (en Tailscale). Daar draait dezelfde interface in de
        browser: luisteren en bedienen vanaf een tablet of laptop. Er gaat niets naar internet.
      </p>
      <label className="row">
        <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
        Webtoegang aan
      </label>
      <label className="row">
        HTTPS-poort
        <input
          className="num"
          type="number"
          min={1024}
          max={65535}
          value={draft.httpsPort}
          onChange={(e) => setDraft({ ...draft, httpsPort: Number(e.target.value) || 5809 })}
        />
      </label>
      <label className="row" title="Leeg = geen code. Het is geen account: gewoon een code die de browser één keer vraagt (30 dagen onthouden).">
        Toegangscode
        <input type="text" value={draft.code} placeholder="geen" onChange={(e) => setDraft({ ...draft, code: e.target.value })} />
      </label>
      {draft.enabled && !draft.code.trim() && (
        <p className="warn">Zonder toegangscode kan iedereen op je netwerk die het adres opent de radio bedienen en zenden.</p>
      )}
      <div className="row">
        <button disabled={!dirty || busy} onClick={() => void apply(draft)}>
          opslaan en engine herstarten
        </button>
        {msg && <span className="dim">{msg}</span>}
      </div>
      {st.config.enabled && (
        <div className="web-urls">
          <div className="dim">Open in de browser:</div>
          {st.urls.map((u) => (
            <div key={u} className="row">
              <code>{u}</code>
              <button className="ghost" onClick={() => void navigator.clipboard?.writeText(u)}>
                kopieer
              </button>
            </div>
          ))}
          <p className="dim">
            De eerste keer meldt de browser dat het certificaat niet vertrouwd is (het is door de engine zelf gemaakt).
            Kies "Geavanceerd" → "Doorgaan". Luisteren start met de knop 🔇/🔊 bovenin het TRX-scherm.
          </p>
        </div>
      )}
    </div>
  );
}

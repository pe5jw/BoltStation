// Instellingen → Web: BoltStation in een browser op je LAN (tablet, laptop, telefoon).

import { useEffect, useState } from "react";
import qrcode from "qrcode-generator";
import { isTauri } from "../engine/client";
import { useEngine } from "../engine/hooks";
import { loadCodec, OPUS_KBPS, RX_BUFFERS, RX_FRAMES, type RxCodec, saveCodec, TX_FRAMES, type TxCodec, type WebCodec } from "../engine/opus";

interface WebConfig {
  enabled: boolean;
  httpsPort: number;
  code: string;
  extraNames: string[];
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
        <p>Je gebruikt BoltStation nu via de webtoegang. Aan/uit, poort en toegangscode verander je in de desktop-app op de pc met de radio.</p>
        <CertSection urls={[]} desktop={false} />
        <h3>Audiocompressie (deze browser)</h3>
        <WebCodecSettings />
      </div>
    );
  }
  if (!st || !draft) return <p className="dim">laden…</p>;
  const norm = (c: WebConfig) => JSON.stringify({ ...c, extraNames: (c.extraNames ?? []).filter((x) => x) });
  const dirty = norm(draft) !== norm(st.config);

  const apply = async (c: WebConfig) => {
    setBusy(true);
    setMsg(null);
    try {
      const s = await call<WebStatus>("web_config_set", { config: { ...c, extraNames: (c.extraNames ?? []).filter((x) => x) } });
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
      <label className="row" title="Extra namen in het certificaat, bv. je Tailscale-naam (shack.tail1234.ts.net). Komma-gescheiden.">
        Extra namen
        <input
          type="text"
          value={(draft.extraNames ?? []).join(", ")}
          placeholder="bv. shack.tail1234.ts.net"
          onChange={(e) => setDraft({ ...draft, extraNames: e.target.value.split(",").map((x) => x.trim()) })}
        />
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
      {st.config.enabled && <CertSection urls={st.urls} desktop />}
      <TraySettings />
      <h3>Audiocompressie</h3>
      <p className="dim">
        Opus, framelengte en buffer stel je per apparaat in: open de webtoegang op de tablet of laptop en ga daar naar
        Instellingen → Web. Zo kan een tablet op wifi andere waarden hebben dan een laptop aan de kabel.
      </p>
    </div>
  );
}

/** Instellingen → Audio: compressie voor de webtoegang (per browser bewaard). */
export function WebCodecSettings() {
  const [c, setC] = useState<WebCodec>(loadCodec);
  const set = (n: WebCodec) => {
    setC(n);
    saveCodec(n);
  };
  const rx = c.rx;
  const tx = c.tx;
  return (
    <div className="web-codec">
      <p className="dim">
        Geldt voor deze browser bij webtoegang (in de desktop-app gaat de audio niet over het netwerk). Ontvangen: zo weinig
        mogelijk vertraging. Zenden: kwaliteit eerst, want dat gaat de lucht in.
      </p>
      <h4>Ontvangen (RX)</h4>
      <label className="row">
        <input type="checkbox" checked={rx.opus} onChange={(e) => set({ ...c, rx: { ...rx, opus: e.target.checked } })} />
        Opus (anders PCM, ±1500 kbit/s)
      </label>
      <label className="row">
        bitrate
        <select disabled={!rx.opus} value={rx.kbps} onChange={(e) => set({ ...c, rx: { ...rx, kbps: Number(e.target.value) } })}>
          {OPUS_KBPS.map((k) => (
            <option key={k} value={k}>
              {k} kbit/s
            </option>
          ))}
        </select>
      </label>
      <label className="row" title="Kortere frames = minder codeervertraging. Onder 10 ms gebruikt Opus alleen CELT (iets minder efficiënt bij lage bitrates).">
        frame
        <select disabled={!rx.opus} value={rx.frameMs} onChange={(e) => set({ ...c, rx: { ...rx, frameMs: Number(e.target.value) as RxCodec["frameMs"] } })}>
          {RX_FRAMES.map((f) => (
            <option key={f} value={f}>
              {String(f).replace(".", ",")} ms{f === 2.5 ? " (minste vertraging)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="row" title="Startbuffer in de browser. Kleiner = minder vertraging; bij haperingen groeit hij vanzelf en zakt daarna weer terug.">
        buffer
        <select value={rx.bufferMs} onChange={(e) => set({ ...c, rx: { ...rx, bufferMs: Number(e.target.value) } })}>
          {RX_BUFFERS.map((b) => (
            <option key={b} value={b}>
              {b} ms{b <= 20 ? " (krap: meer haperingen op wifi)" : ""}
            </option>
          ))}
        </select>
      </label>
      <h4>Zenden (microfoon)</h4>
      <label className="row">
        <input type="checkbox" checked={tx.opus} onChange={(e) => set({ ...c, tx: { ...tx, opus: e.target.checked } })} />
        Opus (anders PCM: verliesvrij, ±1500 kbit/s; prima op een bekabeld LAN)
      </label>
      <label className="row">
        bitrate
        <select disabled={!tx.opus} value={tx.kbps} onChange={(e) => set({ ...c, tx: { ...tx, kbps: Number(e.target.value) } })}>
          {OPUS_KBPS.map((k) => (
            <option key={k} value={k}>
              {k} kbit/s
            </option>
          ))}
        </select>
      </label>
      <label className="row">
        frame
        <select disabled={!tx.opus} value={tx.frameMs} onChange={(e) => set({ ...c, tx: { ...tx, frameMs: Number(e.target.value) as TxCodec["frameMs"] } })}>
          {TX_FRAMES.map((f) => (
            <option key={f} value={f}>
              {f} ms
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

interface AppConfig {
  trayAvailable?: boolean;
  closeAction: "ask" | "tray" | "quit";
  startHidden: boolean;
  muteHostInTray: boolean;
}

/** Tray-icoon en achtergrondstand (alleen de desktop-app). */
function TraySettings() {
  const [c, setC] = useState<AppConfig | null>(null);
  useEffect(() => {
    void call<AppConfig>("app_config").then(setC);
  }, []);
  if (!c) return null;
  if (c.trayAvailable === false)
    return (
      <>
        <h3>Tray en achtergrond</h3>
        <p className="warn">
          Geen tray beschikbaar: installeer <code>libayatana-appindicator3-1</code> (Debian/Ubuntu) en start BoltStation opnieuw.
        </p>
      </>
    );
  const set = (n: AppConfig) => {
    setC(n);
    void call<AppConfig>("app_config_set", { config: n }).then(setC);
  };
  return (
    <>
      <h3>Tray en achtergrond</h3>
      <p className="dim">
        BoltStation staat altijd in het systeemvak (tray). Daar kun je het openen, de webtoegang in je browser openen, de
        engine herstarten of afsluiten. In de tray-stand lopen engine en webtoegang gewoon door; wat er via de browser
        gebeurt zie je live terug zodra je BoltStation weer opent.
      </p>
      <label className="row">
        TRX-venster sluiten (X):
        <select value={c.closeAction} onChange={(e) => set({ ...c, closeAction: e.target.value as AppConfig["closeAction"] })}>
          <option value="ask">vragen</option>
          <option value="tray">naar de tray</option>
          <option value="quit">BoltStation afsluiten</option>
        </select>
      </label>
      <label className="row">
        <input type="checkbox" checked={c.startHidden} onChange={(e) => set({ ...c, startHidden: e.target.checked })} />
        Verborgen starten (alleen het tray-icoon; ook met <code>--headless</code>)
      </label>
      <label className="row">
        <input type="checkbox" checked={c.muteHostInTray} onChange={(e) => set({ ...c, muteHostInTray: e.target.checked })} />
        Geluidskaart van deze pc stil in de tray-stand (de browser hoort het gewoon)
      </label>
    </>
  );
}

interface CertInfo {
  kind: "ca" | "custom" | "self-signed";
  subject: string | null;
  notAfter: string | null;
  names: string[];
  caAvailable: boolean;
  certsDir: string;
}

/** QR-code als SVG (offline gemaakt). */
function Qr({ text }: { text: string }) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  return <span className="qr" dangerouslySetInnerHTML={{ __html: q.createSvgTag({ cellSize: 3, margin: 2, scalable: true }) }} />;
}

/** Certificaat: status, BoltStation-CA installeren, eigen certificaat. */
function CertSection({ urls, desktop }: { urls: string[]; desktop: boolean }) {
  const engine = useEngine();
  const [info, setInfo] = useState<CertInfo | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    void fetch(`${engine.baseUrl}/api/boltstation/cert`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setInfo)
      .catch(() => setInfo(null));
  }, [engine]);
  // in de browser: het adres waarop je nu verbonden bent
  const base = urls.length ? urls : [engine.baseUrl || location.origin];
  const caUrls = base.map((u) => `${u.replace(/\/$/, "")}/boltstation-ca.crt`);
  const until = info?.notAfter ? new Date(info.notAfter).toLocaleDateString("nl-NL") : "";
  return (
    <>
      <h3>Certificaat</h3>
      {info?.kind === "custom" ? (
        <p>
          Eigen certificaat in gebruik: <code>{info.subject}</code> (tot {until}). Namen: {info.names.join(", ")}.
          Haal <code>web.crt</code>/<code>web.key</code> of <code>web.pfx</code> uit de certificatenmap om weer de
          BoltStation-CA te gebruiken.
        </p>
      ) : (
        <>
          <p className="dim">
            Installeer de BoltStation-CA één keer per apparaat. Daarna vertrouwt de browser de webtoegang zonder
            waarschuwing, ook als het IP-adres of de poort verandert.
            {info?.names?.length ? ` Het certificaat geldt voor: ${info.names.join(", ")}.` : ""}
          </p>
          {desktop && (
            <div className="row wrap">
              <button
                onClick={() =>
                  void call<string>("web_ca_install")
                    .then(setMsg)
                    .catch((e) => setMsg(String(e)))
                }
              >
                CA vertrouwen op deze pc
              </button>
              <button className="ghost" onClick={() => void call("web_certs_open")}>
                certificatenmap openen
              </button>
            </div>
          )}
          {msg && <pre className="cert-msg">{msg}</pre>}
          <div className="row wrap cert-qrs">
            {caUrls.map((u) => (
              <div key={u} className="cert-qr">
                <Qr text={u} />
                <a href={u} download="boltstation-ca.crt">
                  {u}
                </a>
              </div>
            ))}
          </div>
          <details>
            <summary>Zo installeer je de CA</summary>
            <ul className="cert-steps">
              <li>
                <b>Windows:</b> in de desktop-app de knop "CA vertrouwen op deze pc", of dubbelklik <code>boltstation-ca.crt</code> → Certificaat installeren →
                Huidige gebruiker → "Vertrouwde basiscertificeringsinstanties". Chrome, Edge en Firefox gebruiken dit.
              </li>
              <li>
                <b>Android:</b> scan de QR-code, download het bestand (de browser waarschuwt nog één keer) → Instellingen →
                Beveiliging → Meer beveiligingsinstellingen → Versleuteling en inloggegevens → Certificaat installeren →
                CA-certificaat. Chrome vertrouwt het daarna.
              </li>
              <li>
                <b>iPhone/iPad:</b> open het adres in Safari → Toestaan → Instellingen → Profiel gedownload → Installeer. Zet
                daarna aan: Instellingen → Algemeen → Info → Certificaatvertrouwen → BoltStation CA.
              </li>
              <li>
                <b>Linux:</b> <code>sudo cp boltstation-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates</code>;
                Chrome/Chromium: Instellingen → Beveiliging → Certificaten beheren → Certificaatautoriteiten → Importeren.
              </li>
            </ul>
          </details>
        </>
      )}
      {desktop && (
        <details>
          <summary>Eigen certificaat gebruiken (bv. Tailscale)</summary>
          <p className="dim">
            Zet <code>web.crt</code> + <code>web.key</code> (PEM) of <code>web.pfx</code> (zonder wachtwoord) in de
            certificatenmap{info?.certsDir ? ` (${info.certsDir})` : ""} en herstart de engine (tray → Engine herstarten).
            Met Tailscale krijg je een certificaat dat elk apparaat zonder installatie vertrouwt (dit gaat via internet):
          </p>
          <pre className="cert-msg">tailscale cert --cert-file web.crt --key-file web.key jouw-pc.tailxxxx.ts.net</pre>
          <p className="dim">Open de webtoegang dan via https://jouw-pc.tailxxxx.ts.net:{"<poort>"}/. Het Tailscale-certificaat is 90 dagen geldig; vernieuw het op tijd.</p>
        </details>
      )}
    </>
  );
}

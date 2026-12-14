import { useEffect, useRef, useState } from "react";
import {
  abortCw,
  type CwSettings,
  expandMacro,
  getCwSettings,
  getDxCall,
  type KeyerMode,
  sendCw,
  setCwSettings,
  setDxCall,
} from "../engine/cw";
import { cwKeyStatus, type CwKeyLocal, type CwKeyStatus, loadCwKey, saveCwKey } from "../engine/cwkey";
import { useEngine, useSignal, useStation } from "../engine/hooks";
import { StationHint } from "./Station";
import { Slider } from "../ui/Slider";
import { CwDecoderView } from "./CwDecoder";

import { T } from "../i18n";
// CW-venster: tekst en macro's zenden (F1…F6, Esc = stop), keyer en sidetone.
// Instellingen worden in de engine bewaard (<install>/data).

const KEYER: { id: KeyerMode; label: string; title: string }[] = [
  { id: "Straight", label: T("seinsleutel"), title: T("Rechte sleutel, bug of externe keyer: de HL2 volgt de sleutel") },
  { id: "IambicA", label: T("iambic A"), title: T("Iambic-keyer mode A") },
  { id: "IambicB", label: T("iambic B"), title: T("Iambic-keyer mode B (stuurt na loslaten nog één element)") },
];

export function CwPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";
  const isCw = state?.mode === "CWU" || state?.mode === "CWL";

  const [s, setS] = useState<CwSettings | null>(null);
  const st = useStation();
  const mycall = st.callsign;
  const [call, setCall] = useState(getDxCall());
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const [msg, setMsg] = useState<string>("");
  const [editMacros, setEditMacros] = useState(false);
  const saveTimer = useRef<number>(0);
  const pending = useRef<Partial<CwSettings>>({});

  useEffect(() => {
    getCwSettings(engine).then(setS).catch((e) => setMsg(e.message));
  }, [engine, off]);

  // Call uit de decoder (dubbelklik) of het Log-venster overnemen als tegenstation
  useEffect(() => {
    const own = (c: string) => {
      setCall(c);
      setDxCall(c);
    };
    const h = (e: StorageEvent) => {
      if (e.key === "boltstation.pickCall" && e.newValue) {
        try {
          own(JSON.parse(e.newValue).call);
        } catch {
          /* niet erg */
        }
      }
    };
    const local = (e: Event) => own((e as CustomEvent<string>).detail);
    window.addEventListener("storage", h);
    window.addEventListener("boltstation-pick-call", local);
    return () => {
      window.removeEventListener("storage", h);
      window.removeEventListener("boltstation-pick-call", local);
    };
  }, []);

  // Snelheid kan ook via MIDI (ander venster) veranderen: af en toe ophalen
  useEffect(() => {
    const t = window.setInterval(() => {
      if (Object.keys(pending.current).length) return;
      getCwSettings(engine)
        .then((r) => setS((cur) => (cur && !Object.keys(pending.current).length ? { ...cur, wpm: r.wpm } : cur)))
        .catch(() => {});
    }, 2000);
    return () => window.clearInterval(t);
  }, [engine]);

  // Instellingen: direct lokaal, na 300 ms rust samen naar de engine
  const set = (patch: Partial<CwSettings>) => {
    setS((cur) => (cur ? { ...cur, ...patch } : cur));
    pending.current = { ...pending.current, ...patch };
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const p = pending.current;
      pending.current = {};
      setCwSettings(engine, p)
        .then((r) => setS((cur) => (cur ? { ...cur, ...r, ...pending.current } : r)))
        .catch((e) => setMsg(e.message));
    }, 300);
  };

  const vars = { mycall, call, rst: s?.rstToSend || "599", name: st.name, qth: st.qth, loc: st.grid };

  const send = async (t: string) => {
    const full = expandMacro(t, vars).trim();
    if (!full) return;
    if (!mycall && /\{MYCALL\}/i.test(t)) setMsg("Vul eerst je roepnaam in bij Instellingen → Station.");
    try {
      await sendCw(engine, full, s?.wpm);
      setSent((x) => [...x.slice(-30), full.toUpperCase().replace(/[^A-Z0-9 <>!%(*+,\-./:;=?@\\]/g, "").trim()]);
      setMsg("");
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const stop = () => abortCw(engine).catch((e) => setMsg(e.message));

  const macro = (i: number) => {
    const m = s?.macros[i] ?? "";
    if (m.trim()) void send(m);
  };

  // Sneltoetsen in dit venster: F1…F6 = macro, Esc = stop
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const n = /^F([1-6])$/.exec(e.key);
      if (n && !editMacros) {
        e.preventDefault();
        macro(Number(n[1]) - 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        void stop();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  if (!s) return <div className="panel-body cw">{msg ? <p className="error">{msg}</p> : <p className="dim">{T("CW-instellingen laden…")}</p>}</div>;

  return (
    <div className="panel-body cw">
      {!isCw && (
        <div className="row cw-hint">
          <span className="warn">{T("De radio staat op")}{" "}{state?.mode ?? "?"}{T(", niet op CW.")}</span>
          <button disabled={off} onClick={() => engine.setMode("CWU")}>
            {T("CWU")}
          </button>
          <button disabled={off} onClick={() => engine.setMode("CWL")}>
            {T("CWL")}
          </button>
        </div>
      )}

      <div className="row wrap">
        <StationHint />
        <label className="row">
          <span className="dim">{T("tegenstation")}</span>
          <input
            className="cw-call"
            value={call}
            onChange={(e) => {
              setCall(e.target.value.toUpperCase());
              setDxCall(e.target.value.toUpperCase());
            }}
            title={T("Roepnaam van het tegenstation, voor {CALL} in de macro's")}
          />
        </label>
        <label className="row">
          <span className="dim">{T("RST")}</span>
          <input className="cw-rst" value={s.rstToSend ?? "599"} onChange={(e) => set({ rstToSend: e.target.value.toUpperCase() })} title={T("Rapport voor {RST}")} />
        </label>
      </div>

      <div className="cw-macros">
        {s.macros.map((m, i) =>
          editMacros ? (
            <label key={i} className="cw-macro-edit">
              <span className="dim">F{i + 1}</span>
              <input
                value={m}
                onChange={(e) => {
                  const macros = [...s.macros];
                  macros[i] = e.target.value;
                  set({ macros });
                }}
              />
            </label>
          ) : (
            <button key={i} disabled={off || !m.trim()} onClick={() => macro(i)} title={m ? expandMacro(m, vars) : T("leeg — klik op 'macro's bewerken'")}>
              <span className="dim">F{i + 1}</span> {m ? m.slice(0, 22) : T("(leeg)")}
            </button>
          ),
        )}
      </div>
      <div className="row">
        <button className="ghost" onClick={() => setEditMacros(!editMacros)}>
          {editMacros ? T("klaar") : T("macro's bewerken")}
        </button>
        {editMacros && <span className="dim small">{T("{MYCALL} {NAME} {QTH} {LOC} {CALL} {RST}")} {T("worden ingevuld. Prosigns: &lt;AR&gt; &lt;SK&gt; &lt;KN&gt; &lt;BT&gt; &lt;BK&gt;")}</span>}
      </div>

      <div className="row cw-send">
        <input
          className="cw-text"
          placeholder={T("tekst om te seinen, Enter = zenden")}
          value={text}
          disabled={off}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              void send(text);
              setText("");
            }
          }}
        />
        <button className="primary" disabled={off || !text.trim()} onClick={() => (void send(text), setText(""))}>
          {T("zend")}
        </button>
        <button className="warn" disabled={off} onClick={() => void stop()} title={T("Direct stoppen en de wachtrij legen (Esc)")}>
          {T("stop")}
        </button>
      </div>
      {msg && <p className="error small">{msg}</p>}
      {sent.length > 0 && <div className="cw-sent mono">{sent.slice(-6).map((t, i) => <div key={i}>{t}</div>)}</div>}

      <h3>{T("Ontvangen (decoder)")}</h3>
      <CwDecoderView />

      <div className="agc-custom">
        <Slider label={T("snelheid")} min={5} max={50} value={s.wpm} reset={20} format={(v) => `${v} wpm`} title={T("Seinsnelheid. Dubbelklik = 20 wpm")} onChange={(v) => set({ wpm: v })} />
      </div>
      <p className="dim small">{T("Keyer, break-in en meeluistertoon: Instellingen → CW.")}</p>
    </div>
  );
}

/** CW-instellingen (Instellingen → CW): keyer, break-in, meeluistertoon. */
export function CwSettingsPanel() {
  const engine = useEngine();
  const [s, setS] = useState<CwSettings | null>(null);
  const [msg, setMsg] = useState("");
  const saveTimer = useRef<number>(0);
  const pending = useRef<Partial<CwSettings>>({});
  useEffect(() => {
    getCwSettings(engine).then(setS).catch((e) => setMsg(e.message));
  }, [engine]);
  const set = (patch: Partial<CwSettings>) => {
    setS((cur) => (cur ? { ...cur, ...patch } : cur));
    pending.current = { ...pending.current, ...patch };
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const p = pending.current;
      pending.current = {};
      setCwSettings(engine, p)
        .then((r) => setS((cur) => (cur ? { ...cur, ...r, ...pending.current } : r)))
        .catch((e) => setMsg(e.message));
    }, 300);
  };
  if (!s) return <div className="panel-body">{msg ? <p className="error">{msg}</p> : <p className="dim">{T("laden…")}</p>}</div>;
  return (
    <div className="panel-body cw">
      <h3>{T("Keyer")}</h3>
      <div className="agc-custom">
        <Slider label={T("snelheid")} min={5} max={50} value={s.wpm} reset={20} format={(v) => `${v} wpm`} title={T("Seinsnelheid. Dubbelklik = 20 wpm")} onChange={(v) => set({ wpm: v })} />
        <Slider
          label={T("Farnsworth")}
          min={0}
          max={50}
          value={s.farnsworthWpm ?? 0}
          reset={0}
          format={(v) => (v === 0 ? "uit" : `${v} wpm`)}
          title={T("Tekens op deze snelheid, met extra ruimte ertussen (leerhulp). 0 = uit")}
          onChange={(v) => set({ farnsworthWpm: v === 0 ? 0 : Math.max(5, v) })}
        />
        <div className="row wrap">
          {KEYER.map((k) => (
            <button key={k.id} title={k.title} className={s.keyerMode === k.id ? "on" : ""} onClick={() => set({ keyerMode: k.id })}>
              {k.label}
            </button>
          ))}
          <label className="row" title={T("Punt en streep van de paddle omwisselen")}>
            <input type="checkbox" checked={s.paddleReverse} onChange={(e) => set({ paddleReverse: e.target.checked })} />
            {T("paddle omgekeerd")}
          </label>
        </div>
        <Slider label={T("gewicht")} min={33} max={66} value={s.weight} reset={50} title={T("Verhouding punt/ruimte. 50 = normaal")} onChange={(v) => set({ weight: v })} />
        <p className="dim small">
          {T("Sleutel op de HL2: KEY/PTT-jack (3,5 mm; punt = seinlijn, ring = PTT, huls = massa). Handsleutel, bug of de uitgang van een externe keyer (K3NG, Winkeyer) →")}{" "}<i>{T("seinsleutel")}</i>{T(": de HL2 zendt direct, snelheid doet dan niets. De standaard HL2-firmware heeft géén eigen keyer: een paddle direct op de HL2 werkt niet en iambic A/B hierboven doet dan niets. Paddle: via een externe keyer, of via MIDI met de keyer van BoltStation (hieronder).")}
        </p>
      </div>

      <h3>{T("Break-in")}</h3>
      <div className="agc-custom">
        <label className="row" title={T("De radio gaat vanzelf zenden zodra je seint")}>
          <input type="checkbox" checked={s.breakIn} onChange={(e) => set({ breakIn: e.target.checked })} />
          {T("break-in (QSK / semi)")}
        </label>
        <Slider label={T("naloop")} min={0} max={1000} step={10} value={s.hangMs} reset={300} disabled={!s.breakIn} format={(v) => `${v} ms`}
          title={T("Hoe lang de zender aan blijft na het laatste teken. Dubbelklik = 300 ms")} onChange={(v) => set({ hangMs: v })} />
        <Slider label={T("RF-vertraging")} min={-1} max={255} value={s.rfDelayMs} reset={-1} format={(v) => (v < 0 ? "standaard" : `${v} ms`)}
          title={T("Wachttijd tussen zender aan en het eerste teken, voor een versterker met relais. Dubbelklik = standaard")} onChange={(v) => set({ rfDelayMs: v })} />
      </div>

      <h3>{T("Meeluistertoon")}</h3>
      <div className="agc-custom">
        <label className="row">
          <input type="checkbox" checked={s.sidetoneEnabled} onChange={(e) => set({ sidetoneEnabled: e.target.checked })} />
          {T("meeluistertoon")}
        </label>
        <Slider label={T("toonhoogte")} min={200} max={1200} step={10} value={s.sidetoneHz} reset={600} format={(v) => `${v} Hz`}
          title={T("Toonhoogte van de meeluistertoon. Dubbelklik = 600 Hz")} onChange={(v) => set({ sidetoneHz: v })} />
        <Slider label={T("volume")} min={-60} max={0} value={Math.round(s.sidetoneGainDb)} reset={-12} format={(v) => `${v} dB`}
          title={T("Volume van de meeluistertoon")} onChange={(v) => set({ sidetoneGainDb: v })} />
      </div>
      <h3>{T("MIDI-seinsleutel")}</h3>
      <MidiKeySettings engineSidetone={s.sidetoneEnabled} />
      {msg && <p className="error small">{msg}</p>}
    </div>
  );
}

/** Instellingen voor seinen met een MIDI-sleutel of -paddle (keyer in de app). */
function MidiKeySettings({ engineSidetone }: { engineSidetone: boolean }) {
  const engine = useEngine();
  const [l, setL] = useState<CwKeyLocal>(loadCwKey());
  const [tci, setTci] = useState<{ currentlyEnabled: boolean; currentPort: number; currentBindAddress: string; pendingPort: number; pendingBindAddress: string } | null>(null);
  const [st, setSt] = useState<CwKeyStatus | null>(null);
  const [msg, setMsg] = useState("");
  const upd = (p: Partial<CwKeyLocal>) => {
    const n = { ...l, ...p };
    setL(n);
    saveCwKey(n);
  };
  useEffect(() => {
    let alive = true;
    const tick = () => {
      fetch(`${engine.baseUrl}/api/tci/status`)
        .then((r) => r.json())
        .then((t) => alive && setTci(t))
        .catch(() => {});
      cwKeyStatus()
        .then((x) => alive && setSt(x))
        .catch(() => {});
    };
    tick();
    const t = window.setInterval(tick, 2000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [engine]);
  const enableTci = async () => {
    // je eigen keuze (alleen deze pc of ook LAN, Instellingen → Koppelingen) blijft staan
    const port = tci?.pendingPort || 40001;
    const bindAddress = tci?.pendingBindAddress || "127.0.0.1";
    const r = await fetch(`${engine.baseUrl}/api/tci/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, bindAddress, port }),
    }).catch(() => null);
    if (!r?.ok) return setMsg("TCI aanzetten lukte niet; doe het via Instellingen → Koppelingen.");
    setMsg("TCI aangezet; engine herstart…");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("engine_restart");
      setMsg("TCI staat aan.");
    } catch (e) {
      setMsg(`TCI staat klaar, maar de engine moet nog herstarten (Instellingen → Koppelingen): ${String(e)}`);
    }
  };


  return (
    <div className="agc-custom">
      <div className="row wrap">
        <span className="dim">{T("paddle")}</span>
        {(["A", "B"] as const).map((m) => (
          <button
            key={m}
            className={l.iambic === m ? "on" : ""}
            title={m === "A" ? T("Iambic A: na loslaten stopt de keyer direct") : T("Iambic B: na loslaten van een kneep volgt nog één element")}
            onClick={() => upd({ iambic: m })}
          >
            {T("iambic")}{" "}{m}
          </button>
        ))}
        <span className="dim small">{T("snelheid, gewicht en omwisselen: zie Keyer hierboven")}</span>
      </div>
      <label className="row">
        <input type="checkbox" checked={l.sidetone} onChange={(e) => upd({ sidetone: e.target.checked })} />
        {T("meeluistertoon op de pc (zonder vertraging)")}
      </label>
      {l.sidetone && (
        <Slider label={T("volume")} min={0} max={100} value={l.sidetoneVolume} reset={40} format={(v) => `${v}%`}
          title={T("Volume van de eigen meeluistertoon. Dubbelklik = 40%")} onChange={(v) => upd({ sidetoneVolume: v })} />
      )}
      {l.sidetone && engineSidetone && (
        <p className="dim small">{T("Hoor je de toon dubbel (met een echo)? Zet dan de meeluistertoon van de engine hierboven uit.")}</p>
      )}
      <div className="row wrap small">
        {!tci ? (
          <span className="dim">…</span>
        ) : !tci.currentlyEnabled ? (
          <>
            <span className="warn">{T("TCI staat uit; de MIDI-sleutel seint via TCI.")}</span>
            <button onClick={enableTci} title={T("Herstart de engine even; LAN of alleen deze pc stel je in bij Koppelingen → TCI")}>{T("TCI aanzetten")}</button>
          </>
        ) : st?.error ? (
          <span className="warn">{st.error}</span>
        ) : st?.connected ? (
          <span className="ok">{T("verbonden met TCI-poort")}{" "}{tci.currentPort} ({tci.currentBindAddress === "127.0.0.1" ? T("alleen deze pc") : T("ook via het LAN")}) · {st.elements} {T("keer geseind")}</span>
        ) : (
          <span className="dim">{T("klaar (TCI-poort")}{" "}{tci.currentPort}, {tci.currentBindAddress === "127.0.0.1" ? T("alleen deze pc") : T("ook via het LAN")}{T("); verbindt bij de eerste keer seinen")}</span>
        )}
        {msg && <span className="dim">{msg}</span>}
      </div>
      <p className="dim small">
        {T("Sleutel of paddle koppelen: Instellingen → MIDI → groep")}{" "}<b>{T("Seinsleutel (MIDI)")}</b> → <i>{T("Handsleutel")}</i>, <i>{T("Paddle punt")}</i> {T("en")}{" "}
        <i>{T("Paddle streep")}</i> {T("leren. Elk MIDI-apparaat dat noten of knoppen stuurt werkt. De keyer draait in BoltStation; de engine zet de zender aan en uit (break-in). Een sleutel rechtstreeks op de KEY-aansluiting van de HL2 is altijd sneller dan via de pc.")}
      </p>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  abortCw,
  type CwSettings,
  expandMacro,
  getCwSettings,
  getDxCall,
  getOperator,
  type KeyerMode,
  sendCw,
  setCwSettings,
  setDxCall,
  setOperator,
} from "../engine/cw";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";
import { CwDecoderView } from "./CwDecoder";

// CW-venster: tekst en macro's zenden (F1…F6, Esc = stop), keyer en sidetone.
// Instellingen worden in de engine bewaard (<install>/data).

const KEYER: { id: KeyerMode; label: string; title: string }[] = [
  { id: "Straight", label: "seinsleutel", title: "Rechte sleutel, bug of externe keyer: de HL2 volgt de sleutel" },
  { id: "IambicA", label: "iambic A", title: "Iambic-keyer mode A" },
  { id: "IambicB", label: "iambic B", title: "Iambic-keyer mode B (stuurt na loslaten nog één element)" },
];

export function CwPanel() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";
  const isCw = state?.mode === "CWU" || state?.mode === "CWL";

  const [s, setS] = useState<CwSettings | null>(null);
  const [mycall, setMycall] = useState("");
  const [grid, setGrid] = useState("");
  const [call, setCall] = useState(getDxCall());
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const [msg, setMsg] = useState<string>("");
  const [editMacros, setEditMacros] = useState(false);
  const saveTimer = useRef<number>(0);
  const pending = useRef<Partial<CwSettings>>({});

  useEffect(() => {
    getCwSettings(engine).then(setS).catch((e) => setMsg(e.message));
    getOperator(engine)
      .then((o) => {
        setMycall(o.callsign ?? "");
        setGrid(o.grid ?? "");
      })
      .catch(() => {});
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

  const vars = { mycall, call, rst: s?.rstToSend || "599" };

  const send = async (t: string) => {
    const full = expandMacro(t, vars).trim();
    if (!full) return;
    if (!mycall && /\{MYCALL\}/i.test(t)) setMsg("Vul eerst je eigen roepnaam in.");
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

  if (!s) return <div className="panel-body cw">{msg ? <p className="error">{msg}</p> : <p className="dim">CW-instellingen laden…</p>}</div>;

  return (
    <div className="panel-body cw">
      {!isCw && (
        <div className="row cw-hint">
          <span className="warn">De radio staat op {state?.mode ?? "?"}, niet op CW.</span>
          <button disabled={off} onClick={() => engine.setMode("CWU")}>
            CWU
          </button>
          <button disabled={off} onClick={() => engine.setMode("CWL")}>
            CWL
          </button>
        </div>
      )}

      <div className="row wrap">
        <label className="row">
          <span className="dim">mijn call</span>
          <input
            className="cw-call"
            value={mycall}
            onChange={(e) => setMycall(e.target.value.toUpperCase())}
            onBlur={() => setOperator(engine, mycall, grid).catch((e) => setMsg(e.message))}
            title="Je eigen roepnaam, voor {MYCALL} in de macro's. Wordt alleen lokaal bewaard."
          />
        </label>
        <label className="row">
          <span className="dim">tegenstation</span>
          <input
            className="cw-call"
            value={call}
            onChange={(e) => {
              setCall(e.target.value.toUpperCase());
              setDxCall(e.target.value.toUpperCase());
            }}
            title="Roepnaam van het tegenstation, voor {CALL} in de macro's"
          />
        </label>
        <label className="row">
          <span className="dim">RST</span>
          <input className="cw-rst" value={s.rstToSend ?? "599"} onChange={(e) => set({ rstToSend: e.target.value.toUpperCase() })} title="Rapport voor {RST}" />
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
            <button key={i} disabled={off || !m.trim()} onClick={() => macro(i)} title={m ? expandMacro(m, vars) : "leeg — klik op 'macro's bewerken'"}>
              <span className="dim">F{i + 1}</span> {m ? m.slice(0, 22) : "(leeg)"}
            </button>
          ),
        )}
      </div>
      <div className="row">
        <button className="ghost" onClick={() => setEditMacros(!editMacros)}>
          {editMacros ? "klaar" : "macro's bewerken"}
        </button>
        {editMacros && <span className="dim small">{"{MYCALL} {CALL} {RST}"} worden ingevuld. Prosigns: &lt;AR&gt; &lt;SK&gt; &lt;KN&gt; &lt;BT&gt; &lt;BK&gt;</span>}
      </div>

      <div className="row cw-send">
        <input
          className="cw-text"
          placeholder="tekst om te seinen, Enter = zenden"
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
          zend
        </button>
        <button className="warn" disabled={off} onClick={() => void stop()} title="Direct stoppen en de wachtrij legen (Esc)">
          stop
        </button>
      </div>
      {msg && <p className="error small">{msg}</p>}
      {sent.length > 0 && <div className="cw-sent mono">{sent.slice(-6).map((t, i) => <div key={i}>{t}</div>)}</div>}

      <h3>Ontvangen (decoder)</h3>
      <CwDecoderView />

      <div className="agc-custom">
        <Slider label="snelheid" min={5} max={50} value={s.wpm} reset={20} format={(v) => `${v} wpm`} title="Seinsnelheid. Dubbelklik = 20 wpm" onChange={(v) => set({ wpm: v })} />
      </div>
      <p className="dim small">Keyer, break-in en meeluistertoon: Instellingen → CW.</p>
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
  if (!s) return <div className="panel-body">{msg ? <p className="error">{msg}</p> : <p className="dim">laden…</p>}</div>;
  return (
    <div className="panel-body cw">
      <h3>Keyer</h3>
      <div className="agc-custom">
        <Slider label="snelheid" min={5} max={50} value={s.wpm} reset={20} format={(v) => `${v} wpm`} title="Seinsnelheid. Dubbelklik = 20 wpm" onChange={(v) => set({ wpm: v })} />
        <Slider
          label="Farnsworth"
          min={0}
          max={50}
          value={s.farnsworthWpm ?? 0}
          reset={0}
          format={(v) => (v === 0 ? "uit" : `${v} wpm`)}
          title="Tekens op deze snelheid, met extra ruimte ertussen (leerhulp). 0 = uit"
          onChange={(v) => set({ farnsworthWpm: v === 0 ? 0 : Math.max(5, v) })}
        />
        <div className="row wrap">
          {KEYER.map((k) => (
            <button key={k.id} title={k.title} className={s.keyerMode === k.id ? "on" : ""} onClick={() => set({ keyerMode: k.id })}>
              {k.label}
            </button>
          ))}
          <label className="row" title="Punt en streep van de paddle omwisselen">
            <input type="checkbox" checked={s.paddleReverse} onChange={(e) => set({ paddleReverse: e.target.checked })} />
            paddle omgekeerd
          </label>
        </div>
        <Slider label="gewicht" min={33} max={66} value={s.weight} reset={50} title="Verhouding punt/ruimte. 50 = normaal" onChange={(v) => set({ weight: v })} />
      </div>

      <h3>Break-in</h3>
      <div className="agc-custom">
        <label className="row" title="De radio gaat vanzelf zenden zodra je seint">
          <input type="checkbox" checked={s.breakIn} onChange={(e) => set({ breakIn: e.target.checked })} />
          break-in (QSK / semi)
        </label>
        <Slider label="naloop" min={0} max={1000} step={10} value={s.hangMs} reset={300} disabled={!s.breakIn} format={(v) => `${v} ms`}
          title="Hoe lang de zender aan blijft na het laatste teken. Dubbelklik = 300 ms" onChange={(v) => set({ hangMs: v })} />
        <Slider label="RF-vertraging" min={-1} max={255} value={s.rfDelayMs} reset={-1} format={(v) => (v < 0 ? "standaard" : `${v} ms`)}
          title="Wachttijd tussen zender aan en het eerste teken, voor een versterker met relais. Dubbelklik = standaard" onChange={(v) => set({ rfDelayMs: v })} />
      </div>

      <h3>Meeluistertoon</h3>
      <div className="agc-custom">
        <label className="row">
          <input type="checkbox" checked={s.sidetoneEnabled} onChange={(e) => set({ sidetoneEnabled: e.target.checked })} />
          meeluistertoon
        </label>
        <Slider label="toonhoogte" min={200} max={1200} step={10} value={s.sidetoneHz} reset={600} format={(v) => `${v} Hz`}
          title="Toonhoogte van de meeluistertoon. Dubbelklik = 600 Hz" onChange={(v) => set({ sidetoneHz: v })} />
        <Slider label="volume" min={-60} max={0} value={Math.round(s.sidetoneGainDb)} reset={-12} format={(v) => `${v} dB`}
          title="Volume van de meeluistertoon" onChange={(v) => set({ sidetoneGainDb: v })} />
      </div>
      {msg && <p className="error small">{msg}</p>}
    </div>
  );
}

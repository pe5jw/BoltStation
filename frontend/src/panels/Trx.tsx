import { useEffect, useState } from "react";
import { MODES, type DiscoveredRadio, type RxMode } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { isBypassed } from "../engine/wire";
import { Panadapter } from "./Panadapter";
import { EngineDownBanner, FirewallBanner, LogDialog } from "./Diagnostics";

// Hoofdscherm: verbinding, VFO, band, mode, filter, TX, meters, panadapter.

const BANDS: { name: string; hz: number; mode: RxMode }[] = [
  { name: "160", hz: 1_840_000, mode: "LSB" },
  { name: "80", hz: 3_700_000, mode: "LSB" },
  { name: "60", hz: 5_354_000, mode: "USB" },
  { name: "40", hz: 7_100_000, mode: "LSB" },
  { name: "30", hz: 10_136_000, mode: "DIGU" },
  { name: "20", hz: 14_200_000, mode: "USB" },
  { name: "17", hz: 18_130_000, mode: "USB" },
  { name: "15", hz: 21_200_000, mode: "USB" },
  { name: "12", hz: 24_940_000, mode: "USB" },
  { name: "10", hz: 28_500_000, mode: "USB" },
  { name: "6", hz: 50_150_000, mode: "USB" },
];

const FILTERS: Record<string, number[]> = {
  ssb: [1800, 2100, 2400, 2700, 3000, 3600],
  cw: [50, 100, 250, 500, 1000],
  am: [6000, 8000, 10000],
  dig: [500, 1000, 3000],
};

function filterFamily(mode: RxMode) {
  if (mode === "CWL" || mode === "CWU") return "cw";
  if (mode === "AM" || mode === "SAM" || mode === "DSB" || mode === "FM") return "am";
  if (mode === "DIGL" || mode === "DIGU") return "dig";
  return "ssb";
}

/** Filtergrenzen t.o.v. VFO, zoals de engine ze verwacht (LSB negatief). */
function filterEdges(mode: RxMode, bw: number): [number, number] {
  switch (filterFamily(mode)) {
    case "cw":
    case "am":
      return [-bw / 2, bw / 2];
    default:
      return mode === "LSB" || mode === "DIGL" ? [-(bw + 150), -150] : [150, bw + 150];
  }
}

const STEPS = [1, 10, 50, 100, 500, 1000, 5000, 10000];

export function Trx() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const [step, setStep] = useState(100);
  const connected = state?.status === "Connected";

  return (
    <div className="trx">
      <ConnectBar />
      <div className="trx-top">
        <Vfo hz={state?.vfoHz ?? 0} step={step} disabled={!connected} />
        <div className="trx-col">
          <Meters />
        </div>
      </div>
      <div className="row wrap">
        {BANDS.map((b) => (
          <button
            key={b.name}
            disabled={!connected}
            onClick={async () => {
              await engine.setMode(b.mode);
              await engine.setVfo(b.hz);
            }}
          >
            {b.name}m
          </button>
        ))}
      </div>
      <div className="row wrap">
        {MODES.map((m) => (
          <button key={m} disabled={!connected} className={state?.mode === m ? "on" : ""} onClick={() => engine.setMode(m)}>
            {m}
          </button>
        ))}
        <span className="sep" />
        {state &&
          FILTERS[filterFamily(state.mode)].map((bw) => {
            const [lo, hi] = filterEdges(state.mode, bw);
            const on = state.filterLowHz === lo && state.filterHighHz === hi;
            return (
              <button key={bw} disabled={!connected} className={on ? "on" : ""} onClick={() => engine.setFilter(lo, hi)}>
                {bw >= 1000 ? `${bw / 1000}k` : bw}
              </button>
            );
          })}
        <span className="sep" />
        <label className="dim">
          stap
          <select value={step} onChange={(e) => setStep(+e.target.value)}>
            {STEPS.map((s) => (
              <option key={s} value={s}>
                {s >= 1000 ? `${s / 1000} kHz` : `${s} Hz`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <TxBar disabled={!connected} />
      <Panadapter step={step} />
    </div>
  );
}

const RATES = [48_000, 96_000, 192_000, 384_000];

function ConnectBar() {
  const engine = useEngine();
  const link = useSignal(engine.link);
  const state = useSignal(engine.state);
  const err = useSignal(engine.lastError);
  const [radios, setRadios] = useState<DiscoveredRadio[]>([]);
  const [ip, setIp] = useState(() => localStorage.getItem("boltstation.radioIp") ?? "");
  const [rate, setRate] = useState(() => Number(localStorage.getItem("boltstation.sampleRate")) || 48_000);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);

  const describe = (r: DiscoveredRadio) =>
    `${r.boardId} op ${r.ipAddress}, firmware ${r.firmwareVersion}${r.busy ? " — BEZET door ander programma" : ""}`;

  const discover = async () => {
    setBusy(true);
    setInfo(null);
    try {
      const found = await engine.discover();
      setRadios(found);
      if (found.length === 0) setInfo("Geen radio gevonden in het eigen netwerk. Zit hij in een ander subnet? Vul het IP in en klik Probe.");
      else {
        setInfo(found.map(describe).join(" · "));
        if (!ip) setIp(found[0].ipAddress);
      }
    } catch (e) {
      engine.lastError.set(String(e));
    } finally {
      setBusy(false);
    }
  };

  const probe = async () => {
    setBusy(true);
    setInfo(null);
    try {
      const r = await engine.probe(ip);
      setRadios([r]);
      setInfo(describe(r));
      engine.lastError.set(null);
    } catch {
      engine.lastError.set(`Geen antwoord van ${ip} op UDP-poort 1024. Klopt het IP, en is het subnet bereikbaar (ping)?`);
    } finally {
      setBusy(false);
    }
  };

  const connect = async (force = false) => {
    localStorage.setItem("boltstation.radioIp", ip);
    localStorage.setItem("boltstation.sampleRate", String(rate));
    setBusy(true);
    setInfo(force ? "Radio overnemen…" : "Verbinden…");
    await engine.connect(ip, rate, force);
    setBusy(false);
    setInfo(null);
  };

  const connected = state?.status === "Connected";
  const radioBusy = err?.includes("already in use") ?? false;

  return (
    <>
      <div className="row connect wrap">
        <span className={`led ${link}`} title={`engine: ${link}`} />
        <span className="dim status">engine {link === "online" ? "verbonden" : "offline"}</span>
        <span className="sep" />
        <span className={`led ${connected ? "online" : state?.status === "Connecting" ? "connecting" : "offline"}`} />
        <span className="dim status">{state?.status ?? "—"}</span>
        {connected ? (
          <>
            <span>{state?.endpoint}</span>
            <span className="dim">{(state?.sampleRate ?? 0) / 1000} kHz</span>
            <button onClick={() => engine.disconnect()}>Verbreek</button>
          </>
        ) : (
          <>
            <button disabled={busy || link !== "online"} onClick={discover}>Zoek HL2</button>
            <input
              list="radios"
              placeholder="IP-adres HL2"
              value={ip}
              onChange={(e) => setIp(e.target.value.trim())}
              size={15}
            />
            <datalist id="radios">
              {radios.map((r) => (
                <option key={r.ipAddress} value={r.ipAddress}>
                  {describe(r)}
                </option>
              ))}
            </datalist>
            <button disabled={busy || !ip || link !== "online"} onClick={probe} title="Vraag de HL2 direct op dit IP, ook in een ander subnet">
              Probe
            </button>
            <select value={rate} onChange={(e) => setRate(+e.target.value)} title="Lager = minder data; 48 kHz is aan te raden via VPN/Tailscale">
              {RATES.map((r) => (
                <option key={r} value={r}>{r / 1000} kHz</option>
              ))}
            </select>
            <button disabled={busy || !ip || link !== "online"} onClick={() => connect()} className="primary">
              Verbind
            </button>
            {radioBusy && (
              <button disabled={busy} onClick={() => connect(true)} title="Stopt het andere programma dat de radio vasthoudt">
                Overnemen
              </button>
            )}
          </>
        )}
        <span className="spacer" />
        <button className="ghost" onClick={() => setShowLog(true)}>Engine-log</button>
      </div>
      {info && <div className="dim info">{info}</div>}
      {err && <div className="error">{err}</div>}
      <EngineDownBanner />
      <FirewallBanner />
      {showLog && <LogDialog onClose={() => setShowLog(false)} />}
    </>
  );
}

function Vfo({ hz, step, disabled }: { hz: number; step: number; disabled: boolean }) {
  const engine = useEngine();
  const [editing, setEditing] = useState(false);
  const digits = Math.max(0, Math.round(hz)).toString().padStart(8, "0").split("");
  const n = digits.length;

  const wheel = (e: React.WheelEvent, place: number) => {
    if (disabled || e.ctrlKey) return;
    e.stopPropagation();
    const d = (e.deltaY < 0 ? 1 : -1) * 10 ** place;
    engine.setVfo(Math.max(0, hz + d));
  };

  if (editing) {
    return (
      <form
        className="vfo"
        onSubmit={(e) => {
          e.preventDefault();
          const v = parseFloat(String(new FormData(e.currentTarget).get("f")).replace(",", "."));
          if (Number.isFinite(v)) engine.setVfo(v < 100 ? v * 1e6 : v * 1e3); // <100 = MHz, anders kHz
          setEditing(false);
        }}
      >
        <input name="f" autoFocus placeholder="MHz of kHz" onBlur={() => setEditing(false)} />
      </form>
    );
  }

  return (
    <div
      className={`vfo ${disabled ? "dim" : ""}`}
      title={`Muiswiel op een cijfer = dat cijfer verstellen · dubbelklik = frequentie typen · stap ${step} Hz`}
      onDoubleClick={() => !disabled && setEditing(true)}
    >
      {digits.map((d, i) => {
        const place = n - 1 - i;
        const lead = i < n - 7 && digits.slice(0, i + 1).every((x) => x === "0");
        return (
          <span key={i} className={`digit ${lead ? "lead" : ""}`} onWheel={(e) => wheel(e, place)}>
            {d}
            {(place === 6 || place === 3) && <span className="dot">.</span>}
          </span>
        );
      })}
      <span className="unit">MHz</span>
    </div>
  );
}

function Bar({ label, value, min, max, text, warn }: { label: string; value: number; min: number; max: number; text: string; warn?: number }) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return (
    <div className="meter">
      <span className="meter-label">{label}</span>
      <div className="meter-track">
        <div className={`meter-fill ${warn !== undefined && value > warn ? "hot" : ""}`} style={{ width: `${t * 100}%` }} />
      </div>
      <span className="meter-value">{text}</span>
    </div>
  );
}

function sUnits(dbm: number) {
  if (dbm <= -73) return `S${Math.max(0, Math.round((dbm + 127) / 6))}`;
  return `S9+${Math.round(dbm + 73)}`;
}

function Meters() {
  const engine = useEngine();
  const rx = useSignal(engine.rxMeters);
  const tx = useSignal(engine.txMeters);
  const { mox, tun } = useSignal(engine.mox);
  const keyed = mox || tun;

  if (keyed && tx) {
    return (
      <div className="meters">
        <Bar label="PWR" value={tx.fwdWatts} min={0} max={6} text={`${tx.fwdWatts.toFixed(1)} W`} />
        <Bar label="SWR" value={tx.swr} min={1} max={3} text={tx.swr.toFixed(2)} warn={2} />
        <Bar label="ALC" value={tx.alcGr} min={0} max={20} text={`${tx.alcGr.toFixed(0)} dB`} warn={10} />
        <Bar
          label="MIC"
          value={isBypassed(tx.micPk) ? -60 : tx.micPk}
          min={-60}
          max={0}
          text={isBypassed(tx.micPk) ? "—" : `${tx.micPk.toFixed(0)} dB`}
          warn={-3}
        />
      </div>
    );
  }
  const s = rx?.signalAv ?? -140;
  return (
    <div className="meters">
      <Bar label="S" value={s} min={-127} max={-13} text={rx ? `${sUnits(s)}  ${s.toFixed(0)} dBm` : "—"} />
      <Bar label="ADC" value={rx?.adcPk ?? -120} min={-120} max={0} text={rx ? `${rx.adcPk.toFixed(0)} dBFS` : "—"} warn={-6} />
      <Bar label="AGC" value={rx?.agcGain ?? 0} min={-20} max={100} text={rx ? `${rx.agcGain.toFixed(0)} dB` : "—"} />
    </div>
  );
}

const AF_MIN = -20;
const AF_MAX = 50; // engine-patch 04; ongepatcht stopt de engine bij +20

/** Volume: schuif, muiswiel (1 dB) en mute. */
function AfControl() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const link = useSignal(engine.link);
  const [muted, setMuted] = useState(false);
  const db = state?.rxAfGainDb ?? 0;

  useEffect(() => {
    if (link === "online") engine.getMute().then((m) => setMuted(m.muted)).catch(() => {});
  }, [engine, link]);

  const set = (v: number) => engine.setAfGain(Math.max(AF_MIN, Math.min(AF_MAX, Math.round(v))));

  return (
    <label
      className="dim"
      title="Volume. Muiswiel = 1 dB. Dubbelklik = 0 dB."
      onWheel={(e) => {
        if (e.ctrlKey) return;
        set(db + (e.deltaY < 0 ? 1 : -1));
      }}
    >
      <button
        className={muted ? "on" : ""}
        onClick={async (e) => {
          e.preventDefault();
          const r = await engine.setMute(!muted);
          if (r) setMuted(r.muted);
        }}
        title={muted ? "Geluid aan" : "Geluid uit"}
      >
        {muted ? "🔇" : "🔊"}
      </button>
      AF
      <input
        type="range"
        min={AF_MIN}
        max={AF_MAX}
        step={1}
        value={db}
        onChange={(e) => set(+e.target.value)}
        onDoubleClick={() => set(0)}
      />
      <span className={`mono af-value ${db > 30 ? "warn" : ""}`} title={db > 30 ? "Hoog: sterke signalen kunnen vervormen. Leveler is veiliger." : ""}>
        {db > 0 ? `+${db}` : db} dB
      </span>
      <button
        className={state?.rxLevelerEnabled ? "on" : ""}
        onClick={(e) => {
          e.preventDefault();
          engine.setRxLeveler(!state?.rxLevelerEnabled);
        }}
        title="Leveler: maakt zacht geluid tot +24 dB luider en houdt sterke signalen binnen de perken (limiter)"
      >
        Leveler
      </button>
    </label>
  );
}

function TxBar({ disabled }: { disabled: boolean }) {
  const engine = useEngine();
  const { mox, tun } = useSignal(engine.mox);
  const state = useSignal(engine.state);
  return (
    <div className="row">
      <button disabled={disabled} className={`tx ${mox ? "keyed" : ""}`} onClick={() => engine.setMox(!mox)}>
        MOX
      </button>
      <button disabled={disabled} className={`tx ${tun ? "keyed" : ""}`} onClick={() => engine.setTun(!tun)}>
        TUNE
      </button>
      <label className="dim">
        drive
        <input
          type="range"
          min={0}
          max={100}
          disabled={disabled}
          defaultValue={state?.drivePct ?? 0}
          onChange={(e) => engine.setDrive(+e.target.value)}
        />
      </label>
      <span className="sep" />
      <AfControl />
    </div>
  );
}

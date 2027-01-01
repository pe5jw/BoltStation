import { T } from "../i18n";
import { latencyTitle, useLatency } from "./Latency";
import { useLayout } from "../ui/layout";
import { wisdomStep } from "../engine/wisdom";
import { SplitControl } from "./Split";
import { DIG_FILTERS, DIG_SUBS, digCenter, digSub, type DigSub, pskTone, selectDigSub } from "../engine/digmode";
import { RadeStrip, selectRade } from "./Rade";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { isTauri, MODES, type DiscoveredRadio, type RxMode } from "../engine/client";
import { rxPlayer } from "../engine/webaudio";
import { webMic } from "../engine/webmic";
import { useEngine, useSignal } from "../engine/hooks";
import { isBypassed } from "../engine/wire";
import { Panadapter } from "./Panadapter";
import { BANDS, STEPS, tuneStep } from "../engine/tuning";
import { AgcControls } from "./Agc";
import { AnfButton, NbControls, nbChipLabel, NrControls, nrChipLabel, SnbButton } from "./Dsp";
import { PsButton } from "./PureSignal";
import { Slider } from "../ui/Slider";
import { EngineCrashBanner, EngineDownBanner, FirewallBanner, LogDialog } from "./Diagnostics";

// Hoofdscherm: verbinding, VFO, band, mode, filter, TX, meters, panadapter.



const FILTERS: Record<string, number[]> = {
  // 4k t/m 6k = eSSB (vanaf 50 Hz)
  ssb: [1800, 2100, 2400, 2700, 3000, 3600, 4000, 5000, 6000],
  cw: [50, 100, 250, 500, 1000],
  am: [6000, 8000, 10000],
  dig: [250, 500, 1000, 3000],
};

/** Filters breder dan dit (Hz) gelden als eSSB. */
const ESSB_FROM = 3600;

/** Zendfilters voor SSB: [laag, hoog] in Hz audio. */
const TX_FILTERS: { label: string; lo: number; hi: number; title: string }[] = [
  { label: "1,9k", lo: 200, hi: 2100, title: T("Smal (200–2100 Hz): meer punch bij DX en pile-ups") },
  { label: "2,1k", lo: 200, hi: 2300, title: T("Smal (200–2300 Hz)") },
  { label: "2,4k", lo: 150, hi: 2550, title: T("150–2550 Hz") },
  { label: "2,7k", lo: 150, hi: 2850, title: T("Standaard SSB (150–2850 Hz)") },
  { label: "3k", lo: 100, hi: 3100, title: T("Ruim (100–3100 Hz)") },
  { label: T("eSSB 4k"), lo: 50, hi: 4050, title: T("eSSB 50–4050 Hz. Let op het bandplan en drukke banden.") },
  { label: T("eSSB 5k"), lo: 50, hi: 5050, title: T("eSSB 50–5050 Hz. Let op het bandplan en drukke banden.") },
  { label: T("eSSB 6k"), lo: 50, hi: 6050, title: T("eSSB 50–6050 Hz. Let op het bandplan en drukke banden.") },
];

function filterFamily(mode: RxMode) {
  if (mode === "CWL" || mode === "CWU") return "cw";
  if (mode === "AM" || mode === "SAM" || mode === "DSB" || mode === "FM") return "am";
  if (mode === "DIGL" || mode === "DIGU") return "dig";
  return "ssb";
}

/**
 * Filtergrenzen zoals de engine ze verwacht: audio-offsets t.o.v. de LO (LSB-kant negatief).
 *  - CW: rond de CW-toonhoogte (CWU +600, CWL −600), net als de presets van de engine.
 *  - DIG smal (≤ 1 kHz): rond het midden van de RTTY-tonen (2125/2295 → 2210 Hz).
 *  - DIG 3k en SSB: vanaf 150 Hz.
 */
export function filterEdges(mode: RxMode, bw: number, cwPitch = 600, sub: DigSub = digSub.get()): [number, number] {
  switch (filterFamily(mode)) {
    case "cw":
      return mode === "CWL" ? [-(cwPitch + bw / 2), -(cwPitch - bw / 2)] : [cwPitch - bw / 2, cwPitch + bw / 2];
    case "am":
      return [-bw / 2, bw / 2];
    case "dig": {
      // smal: rond het signaal van de gekozen digimode (RTTY-tonen, PSK-toon, WSPR-venster)
      if (bw <= 1000) {
        const c = digCenter(sub);
        return mode === "DIGL" ? [-(c + bw / 2), -(c - bw / 2)] : [c - bw / 2, c + bw / 2];
      }
      const low = sub === "ft8" || sub === "ft4" ? 100 : 150;
      return mode === "DIGL" ? [-(bw + low), -low] : [low, bw + low];
    }
    default: {
      // eSSB (breder dan 3,6 kHz): onderkant 50 Hz voor de lage tonen
      const low = bw > ESSB_FROM ? 50 : 150;
      return mode === "LSB" ? [-(bw + low), -low] : [low, bw + low];
    }
  }
}


/** DIGL/DIGU met een keuzemenu voor de digimode (RTTY, PSK31, WSPR, FT8, FT4). */
function DigButton({ side }: { side: "DIGL" | "DIGU" }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const sub = useSignal(digSub);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const ref = useRef<HTMLSpanElement>(null);
  const connected = state?.status === "Connected";
  const on = state?.mode === side;
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const label = DIG_SUBS.find((d) => d.id === sub)?.label ?? "";
  return (
    <span className="dig-btn" ref={ref}>
      <button disabled={!connected} className={on ? "on" : ""} onClick={() => setOpen((o) => !o)} title={T("Klik: digimode kiezen")}>
        {side}
        {on && <span className="dig-sub"> · {label}</span>} ▾
      </button>
      {open && (
        <div className="dig-menu">
          {DIG_SUBS.map((d) => {
            const fixedU = d.id === "wspr" || d.id === "ft8" || d.id === "ft4";
            return (
              <button
                key={d.id}
                className={on && sub === d.id ? "on" : ""}
                title={d.uitleg}
                onClick={async () => {
                  setOpen(false);
                  const n = await selectDigSub(engine, side, d.id);
                  setNote(n ?? "");
                  if (n) window.setTimeout(() => setNote(""), 5000);
                }}
              >
                {d.label}
                {fixedU && side === "DIGL" && <span className="dim small"> {T("(DIGU)")}</span>}
              </button>
            );
          })}
        </div>
      )}
      {note && <span className="warn small dig-note">{note}</span>}
    </span>
  );
}

export function Trx() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const step = useSignal(tuneStep);
  const connected = state?.status === "Connected";
  useSignal(pskTone); // filterknoppen volgen de PSK-toon
  const layout = useLayout();

  return (
    <div className="trx">
      <ConnectBar />
      {!isTauri() && <WebListenBar />}
      <div className="trx-top">
        <TxKeys disabled={!connected} />
        <div className="trx-vfo">
          <Vfo hz={state?.vfoHz ?? 0} step={step} disabled={!connected} />
          {layout === "full" && <SplitControl />}
          <RadeStrip />
        </div>
        <div className="trx-col">
          <Meters />
          <TxBar disabled={!connected} />
        </div>
      </div>
      {layout === "full" ? (
        <>
          <div className="row wrap">
            <BandButtons />
          </div>
          <div className="row wrap">
            <ModeButtons />
            <span className="sep" />
            <FilterButtons />
            <span className="sep" />
            <span className="dim" title={T("Zendfilter: de audio-bandbreedte van je eigen signaal")}>TX</span>
            <TxFilterButtons />
            <span className="sep" />
            <StepSelect />
          </div>
          <AgcControls />
          <CompactGroups only={["nr", "nb"]} />
        </>
      ) : (
        null
      )}
      <Panadapter
        step={step}
        overlay={
          layout === "compact" ? (
            <CompactGroups lead={<SplitControl compact />} />
          ) : undefined
        }
      />
    </div>
  );
}


function BandButtons({ onPick }: { onPick?: () => void }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  return (
    <>
        {BANDS.map((b) => (
          <button
            key={b.name}
            disabled={!connected}
            className={state && bandOf(state.vfoHz) === b.name ? "on" : ""}
            onClick={async () => {
              await engine.setMode(b.mode);
              await engine.setVfo(b.hz);
              onPick?.();
            }}
          >
            {b.name}m
          </button>
        ))}
    </>
  );
}

function ModeButtons({ onPick }: { onPick?: () => void }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  return (
    <>
        {MODES.map((m) =>
          m === "DIGL" || m === "DIGU" ? (
            <DigButton key={m} side={m} />
          ) : (
            <button key={m} disabled={!connected} className={state?.mode === m ? "on" : ""} onClick={() => { void engine.setMode(m); onPick?.(); }}>
              {m}
            </button>
          ),
        )}
        <button
          disabled={!connected}
          className={state?.mode === "FreeDv" ? "on" : ""}
          title={T("RADE: digitale spraak van FreeDV")}
          onClick={() => void selectRade(engine).catch(() => {})}
        >
          {T("RADE")}
        </button>
    </>
  );
}

function FilterButtons({ onPick }: { onPick?: () => void }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  const sub = useSignal(digSub);
  useSignal(pskTone);
  return (
    <>
        {state &&
          (filterFamily(state.mode) === "dig" ? DIG_FILTERS[sub] : FILTERS[filterFamily(state.mode)]).map((bw) => {
            const [lo, hi] = filterEdges(state.mode, bw, state.cwPitchHz ?? 600);
            const on = state.filterLowHz === lo && state.filterHighHz === hi;
            const essb = filterFamily(state.mode) === "ssb" && bw > ESSB_FROM;
            return (
              <button
                key={bw}
                disabled={!connected}
                className={`${on ? "on" : ""} ${essb ? "essb" : ""}`}
                onClick={() => { void engine.setFilter(lo, hi); onPick?.(); }}
                title={
                  filterFamily(state.mode) === "dig" && bw <= 1000
                    ? T("Smal filter rond {0}", sub === "psk" ? `de PSK-toon (${digCenter(sub)} Hz)` : sub === "wspr" ? T("het WSPR-venster") : T("de RTTY-tonen"))
                    : essb
                      ? T("eSSB-ontvangstfilter {0}–{1} Hz", lo < 0 ? -hi : lo, lo < 0 ? -lo : hi)
                      : undefined
                }
              >
                {bw >= 1000 ? `${bw / 1000}k` : bw}
              </button>
            );
          })}
    </>
  );
}

function StepSelect() {
  const step = useSignal(tuneStep);
  return (
        <label className="dim">
          {T("stap")}
          <select value={step} onChange={(e) => tuneStep.set(+e.target.value)}>
            {STEPS.map((s) => (
              <option key={s} value={s}>
                {s >= 1000 ? T("{0} kHz", s / 1000) : T("{0} Hz", s)}
              </option>
            ))}
          </select>
        </label>
  );
}

/** Stap als knoppen (compacte indeling), net als band en mode. */
function StepButtons({ onPick }: { onPick?: () => void }) {
  const step = useSignal(tuneStep);
  return (
    <>
      {STEPS.map((s) => (
        <button
          key={s}
          className={step === s ? "on" : ""}
          onClick={() => {
            tuneStep.set(s);
            onPick?.();
          }}
        >
          {s >= 1000 ? T("{0} kHz", s / 1000) : T("{0} Hz", s)}
        </button>
      ))}
    </>
  );
}

/** Band uit de VFO-frequentie (voor de knop in de compacte indeling). */
function bandOf(hz: number): string | null {
  const b = BANDS.find((x) => hz >= x.low && hz <= x.high);
  return b ? b.name : null;
}

type Group = "band" | "mode" | "filter" | "txfilter" | "agc" | "step" | "nr" | "nb";
const PIN_KEY = "boltstation.trxPinned";
const loadPins = (): Group[] => {
  try {
    const v = JSON.parse(localStorage.getItem(PIN_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/**
 * Compacte indeling: één regel met de huidige keuzes; klik = keuzes eronder openklappen.
 * `only`: alleen deze knoppen (de uitgebreide indeling gebruikt dat voor NR en NB).
 */
function CompactGroups({ lead, only }: { lead?: ReactNode; only?: Group[] }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const step = useSignal(tuneStep);
  const [open, setOpen] = useState<Group | null>(null);
  const [pins, setPins] = useState<Group[]>(() => loadPins().filter((g) => g !== "step")); // stap kan niet (meer) vastgezet worden
  const ref = useRef<HTMLDivElement>(null);
  // klik buiten het deel = dichtklappen
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const togglePin = (g: Group) => {
    const next = pins.includes(g) ? pins.filter((x) => x !== g) : [...pins, g];
    setPins(next);
    localStorage.setItem(PIN_KEY, JSON.stringify(next));
    if (open === g) setOpen(null);
  };
  const agc = state?.agc?.mode ?? "Med";
  const bw = state ? Math.abs(state.filterHighHz - state.filterLowHz) : 0;
  const label: Record<Group, string> = {
    band: state ? (bandOf(state.vfoHz) ?? "–") + (bandOf(state.vfoHz) ? "m" : "") : "band",
    mode: state?.mode === "FreeDv" ? "RADE" : (state?.mode ?? "mode"),
    filter: "RX " + (bw ? (bw >= 1000 ? `${(bw / 1000).toLocaleString("nl-NL", { maximumFractionDigits: 2 })}k` : `${bw}`) : ""),
    txfilter: "TX " + (txFilterLabel(state) || "–"),
    agc:
      agc === "Fixed"
        ? `AGC Fixed · ${state?.agc?.fixedGainDb ?? 20} dB`
        : `AGC ${agc} · ${state?.agcTopDb ?? 90} dB${state?.autoAgcEnabled ? " auto" : ""}`,
    step: `${T("stap")} ${step >= 1000 ? `${step / 1000} kHz` : `${step} Hz`}`,
    nr: nrChipLabel(state?.nr),
    nb: nbChipLabel(state?.nr),
  };
  // NR en NB lichten op als ze iets doen
  const active = (g: Group) =>
    g === "nr" ? (state?.nr?.nrMode ?? "Off") !== "Off" || !!state?.nr?.anfEnabled
    : g === "nb" ? (state?.nr?.nbMode ?? "Off") !== "Off" || !!state?.nr?.snbEnabled
    : false;
  const body = (g: Group) => {
    const pick = pins.includes(g) ? undefined : () => setOpen(null);
    switch (g) {
      case "band":
        return <BandButtons onPick={pick} />;
      case "mode":
        return <ModeButtons onPick={pick} />;
      case "filter":
        return <FilterButtons onPick={pick} />;
      case "txfilter":
        return <TxFilterButtons onPick={pick} />;
      case "agc":
        return <AgcControls />;
      case "step":
        return <StepButtons onPick={pick} />;
      case "nr":
        return <NrControls extra={<AnfButton />} />;
      case "nb":
        return <NbControls extra={<SnbButton />} />;
    }
  };
  const ssb = state?.mode === "USB" || state?.mode === "LSB";
  const groups: Group[] = only ?? (ssb ? ["band", "mode", "filter", "txfilter", "agc", "step", "nr", "nb"] : ["band", "mode", "filter", "agc", "step", "nr", "nb"]);
  const shown = groups.filter((g) => pins.includes(g) || g === open);
  return (
    <div className="compact-groups" ref={ref}>
      <div className="row wrap">
        {lead}
        {groups.map((g) => (
          <button
            key={g}
            className={`chip ${active(g) ? "on" : ""} ${open === g ? "open" : ""} ${pins.includes(g) ? "pinned" : ""}`}
            onClick={() => (pins.includes(g) ? togglePin(g) : setOpen(open === g ? null : g))}
            title={pins.includes(g) ? T("Vastgezet; klik om los te maken") : T("Klik om te kiezen")}
          >
            {label[g]} <span className="chev">{pins.includes(g) ? "📌" : open === g ? "▴" : "▾"}</span>
          </button>
        ))}
      </div>
      {shown.map((g) => (
        <div key={g} className={`group-body ${pins.includes(g) ? "pinned" : ""}`}>
          <div className="row wrap">{body(g)}</div>
          {g !== "step" && (
            <button className="ghost pin" onClick={() => togglePin(g)} title={pins.includes(g) ? T("Losmaken") : T("Vastzetten: blijft open")}>
              {pins.includes(g) ? T("losmaken") : T("vastzetten")}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

const RATES = [48_000, 96_000, 192_000, 384_000];

function ConnectBar() {
  const engine = useEngine();
  const link = useSignal(engine.link);
  const state = useSignal(engine.state);
  const err = useSignal(engine.lastError);
  const wisdomBusy = useSignal(engine.wisdom)?.phase === 1;
  const [radios, setRadios] = useState<DiscoveredRadio[]>([]);
  const [ip, setIp] = useState(() => localStorage.getItem("boltstation.radioIp") ?? "");
  const [rate, setRate] = useState(() => Number(localStorage.getItem("boltstation.sampleRate")) || 48_000);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);

  const describe = (r: DiscoveredRadio) =>
    `${r.boardId} op ${r.ipAddress}, firmware ${r.firmwareVersion}${r.busy ? T(" — BEZET door ander programma") : ""}`;

  const discover = async () => {
    setBusy(true);
    setInfo(null);
    try {
      const found = await engine.discover();
      setRadios(found);
      if (found.length === 0) setInfo(T("Geen radio gevonden in het eigen netwerk. Zit hij in een ander subnet? Vul het IP in en klik Probe."));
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
    setInfo(force ? T("Radio overnemen…") : "Verbinden…");
    await engine.connect(ip, rate, force);
    setBusy(false);
    setInfo(null);
  };

  const connected = state?.status === "Connected";
  const radioBusy = err?.includes("already in use") ?? false;

  return (
    <>
      <div className="row connect wrap">
        <span className={`led ${link}`} title={T("engine: {0}", link)} />
        <span className="dim status">{T("engine")}{" "}{link === "online" ? T("verbonden") : T("offline")}</span>
        <span className="sep" />
        <span className={`led ${connected ? "online" : state?.status === "Connecting" ? "connecting" : "offline"}`} />
        <span className="dim status">{state?.status ?? "—"}</span>
        {connected ? (
          <>
            <span>{state?.endpoint}</span>
            <span className="dim">{(state?.sampleRate ?? 0) / 1000} kHz</span>
            <button onClick={() => engine.disconnect()}>{T("Verbreek")}</button>
          </>
        ) : (
          <>
            <button disabled={busy || link !== "online"} onClick={discover}>{T("Zoek HL2")}</button>
            <input
              list="radios"
              placeholder={T("IP-adres HL2")}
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
            <button disabled={busy || !ip || link !== "online"} onClick={probe} title={T("Vraag de HL2 direct op dit IP, ook in een ander subnet")}>
              {T("Probe")}
            </button>
            <select value={rate} onChange={(e) => setRate(+e.target.value)} title={T("Lager = minder data; 48 kHz is aan te raden via VPN/Tailscale")}>
              {RATES.map((r) => (
                <option key={r} value={r}>{r / 1000} kHz</option>
              ))}
            </select>
            <button disabled={busy || !ip || link !== "online"} onClick={() => connect()} className="primary">
              {T("Verbind")}
            </button>
            {radioBusy && (
              <button disabled={busy} onClick={() => connect(true)} title={T("Stopt het andere programma dat de radio vasthoudt")}>
                {T("Overnemen")}
              </button>
            )}
          </>
        )}
        <span className="spacer" />
        <button className="ghost" onClick={() => setShowLog(true)}>{T("Engine-log")}</button>
      </div>
      {info && <div className="dim info">{info}</div>}
      <WisdomBanner />
      {err && !(wisdomBusy && /FFTW/.test(err)) && <div className="error">{err}</div>}
      <EngineDownBanner />
      <EngineCrashBanner />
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
        <input name="f" autoFocus placeholder={T("MHz of kHz")} onBlur={() => setEditing(false)} />
      </form>
    );
  }

  return (
    <div
      className={`vfo ${disabled ? "dim" : ""}`}
      title={T("Muiswiel op een cijfer = dat cijfer verstellen · dubbelklik = frequentie typen · stap {0} Hz", step)}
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
  const layout = useLayout();
  const [more, setMore] = useState(() => localStorage.getItem("boltstation.metersMore") === "1");
  const setMoreSaved = (v: boolean) => {
    setMore(v);
    localStorage.setItem("boltstation.metersMore", v ? "1" : "0");
  };

  // RX en TX liggen op elkaar in dezelfde ruimte (alleen de actieve is zichtbaar),
  // zodat de balk bij omschakelen niet van hoogte verandert en het spectrum niet springt.
  const compactLine = layout === "compact" && !more;
  const t = tx ?? { fwdWatts: 0, swr: 1, alcGr: 0, micPk: -60 };
  const txView = compactLine ? (
    <>
      <Bar label={T("PWR")} value={t.fwdWatts} min={0} max={6} text={`${t.fwdWatts.toFixed(1)} W`} />
      <button className="ghost meters-more" onClick={() => setMoreSaved(true)} title={T("Alle zendmeters tonen")}>
        {T("SWR")} {t.swr.toFixed(2)} · {T("ALC")} {t.alcGr.toFixed(0)} dB · {T("MIC")}{" "}
        {isBypassed(t.micPk) ? "—" : `${t.micPk.toFixed(0)} dB`} ▾
      </button>
    </>
  ) : (
    <>
      <Bar label={T("PWR")} value={t.fwdWatts} min={0} max={6} text={`${t.fwdWatts.toFixed(1)} W`} />
      <Bar label={T("SWR")} value={t.swr} min={1} max={3} text={t.swr.toFixed(2)} warn={2} />
      <Bar label={T("ALC")} value={t.alcGr} min={0} max={20} text={`${t.alcGr.toFixed(0)} dB`} warn={10} />
      <Bar
        label={T("MIC")}
        value={isBypassed(t.micPk) ? -60 : t.micPk}
        min={-60}
        max={0}
        text={isBypassed(t.micPk) ? "—" : `${t.micPk.toFixed(0)} dB`}
        warn={-3}
      />
    </>
  );
  const s = rx?.signalAv ?? -140;
  const rxView = compactLine ? (
    <>
      <Bar label="S" value={s} min={-127} max={-13} text={rx ? `${sUnits(s)}  ${s.toFixed(0)} dBm` : "—"} />
      <button className="ghost meters-more" onClick={() => setMoreSaved(true)} title={T("ADC- en AGC-balken tonen")}>
        {T("ADC")}{" "}{rx ? T("{0} dBFS", rx.adcPk.toFixed(0)) : "—"} {T("· AGC")}{" "}{rx ? T("{0} dB", rx.agcGain.toFixed(0)) : "—"} ▾
      </button>
    </>
  ) : (
    <>
      <Bar label="S" value={s} min={-127} max={-13} text={rx ? `${sUnits(s)}  ${s.toFixed(0)} dBm` : "—"} />
      {layout === "compact" && (
        <button className="ghost meters-more" onClick={() => setMoreSaved(false)} title={T("Alleen de S-meter tonen")}>
          ▴
        </button>
      )}
      <Bar label={T("ADC")} value={rx?.adcPk ?? -120} min={-120} max={0} text={rx ? `${rx.adcPk.toFixed(0)} dBFS` : "—"} warn={-6} />
      <Bar label={T("AGC")} value={rx?.agcGain ?? 0} min={-20} max={100} text={rx ? `${rx.agcGain.toFixed(0)} dB` : "—"} />
    </>
  );
  const showTx = keyed;
  return (
    <div className="meters-stack">
      <div className={`meters ${showTx ? "meters-off" : ""}`} aria-hidden={showTx}>
        {rxView}
      </div>
      <div className={`meters ${showTx ? "" : "meters-off"}`} aria-hidden={!showTx}>
        {txView}
      </div>
    </div>
  );
}

const AF_MIN = -20;
const AF_MAX = 50; // engine-patch 04; ongepatcht stopt de engine bij +20

/** Volume: schuif (muiswiel = 1 dB), mute en leveler. */
function AfControl() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const link = useSignal(engine.link);
  const tx = useSignal(engine.mox);
  const [muted, setMuted] = useState(false);
  // MON: alleen tijdens zenden de zendaudio horen. De engine vergeet dat bij
  // opnieuw verbinden en na TUNE, dus na verbinden en na elke uitzending opnieuw zetten.
  const [mon, setMonState] = useState(() => localStorage.getItem("boltstation.mon") === "1");
  const setMon = (on: boolean) => {
    setMonState(on);
    try {
      localStorage.setItem("boltstation.mon", on ? "1" : "0");
    } catch {
      /* niet erg */
    }
    void engine.setMonitorOnTransmit(on).catch(() => {});
  };
  const keyed = tx.mox || tx.tun;
  const lat = useLatency(mon);
  // MON-volume bewaart de engine zelf (-60…0 dB).
  const [monDb, setMonDb] = useState(0);
  useEffect(() => {
    if (link !== "online") return;
    engine
      .get<{ volumeDb?: number }>("/api/tx-audio-suite/preview")
      .then((r) => typeof r.volumeDb === "number" && setMonDb(Math.round(r.volumeDb)))
      .catch(() => {});
  }, [engine, link]);
  useEffect(() => {
    if (link === "online" && !keyed) void engine.setMonitorOnTransmit(mon).catch(() => {});
  }, [engine, link, keyed, mon]);

  useEffect(() => {
    if (link === "online") engine.getMute().then((m) => setMuted(m.muted)).catch(() => {});
  }, [engine, link]);

  return (
    <div className="row">
      <button
        className={muted ? "on" : ""}
        onClick={async () => {
          const r = await engine.setMute(!muted);
          if (r) setMuted(r.muted);
        }}
        title={muted ? T("Geluid aan") : T("Geluid uit")}
      >
        {muted ? "🔇" : "🔊"}
      </button>
      <Slider
        label={T("AF")}
        min={AF_MIN}
        max={AF_MAX}
        value={state?.rxAfGainDb ?? 0}
        reset={0}
        warnAbove={30}
        format={(v) => `${v > 0 ? "+" : ""}${v} dB`}
        title={T("Volume. Muiswiel = 1 dB, Shift = 10 dB, dubbelklik = 0 dB. Boven +30 dB kunnen sterke signalen vervormen.")}
        onChange={(v) => engine.setAfGain(v)}
      />
      <button
        className={state?.rxLevelerEnabled ? "on" : ""}
        onClick={() => engine.setRxLeveler(!state?.rxLevelerEnabled)}
        title={T("Leveler: maakt zacht geluid tot +24 dB luider en houdt sterke signalen binnen de perken (limiter)")}
      >
        {T("Leveler")}
      </button>
      <button
        className={mon ? "on" : ""}
        onClick={() => setMon(!mon)}
        title={T("MON: tijdens zenden je eigen zendaudio horen (na EQ, compressor en filter, zoals hij de lucht in gaat). Bij ontvangst hoor je gewoon de ontvanger.")}
      >
        {T("MON")}
      </button>
      <PsButton />
      {mon && (
        <Slider
          label={T("MON")}
          min={-60}
          max={0}
          value={monDb}
          reset={-20}
          width="90px"
          format={(v) => `${v} dB`}
          title={T("MON-volume: hoe hard je je eigen zendaudio hoort. Muiswiel = 1 dB, Shift = 10 dB, dubbelklik = -20 dB.")}
          onChange={(v) => {
            setMonDb(v);
            void engine.setTxMonitorVolume(v).catch(() => {});
          }}
        />
      )}
      {mon && lat && (
        <span
          className="dim small"
          title={`${T("Vertraging zenden (spraak → zender), Instellingen → Audio voor details:")}\n${latencyTitle(lat.tx)}`}
        >
          TX ≈ {Math.round(lat.txMs)} ms
        </span>
      )}
    </div>
  );
}

function txFilterLabel(state: { txFilterLowHz?: number; txFilterHighHz?: number } | null | undefined) {
  if (!state?.txFilterLowHz || !state?.txFilterHighHz) return "";
  const w = Math.abs(state.txFilterHighHz - state.txFilterLowHz);
  return `${(w / 1000).toLocaleString("nl-NL", { maximumFractionDigits: 1 })}k`;
}

/** MOX en TUNE onder elkaar, links naast de VFO. */
function TxKeys({ disabled }: { disabled: boolean }) {
  const engine = useEngine();
  const { mox, tun } = useSignal(engine.mox);
  return (
    <div className="tx-keys">
      <button disabled={disabled} className={`tx ${mox ? "keyed" : ""}`} onClick={() => engine.setMox(!mox)}>
        MOX
      </button>
      <button disabled={disabled} className={`tx ${tun ? "keyed" : ""}`} onClick={() => engine.setTun(!tun)}>
        TUNE
      </button>
    </div>
  );
}

function TxBar({ disabled }: { disabled: boolean }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  return (
    <div className="row wrap tx-controls">
      <Slider
        label={T("drive")}
        min={0}
        max={100}
        value={state?.drivePct ?? 0}
        disabled={disabled}
        format={(v) => `${v} %`}
        onChange={(v) => engine.setDrive(v)}
      />
      <span className="sep" />
      <AfControl />
    </div>
  );
}

/** Zendfilter voor spraak (USB/LSB), inclusief eSSB tot 6 kHz. */
/** TX-filter als knoppen (SSB), naast het RX-filter. */
function TxFilterButtons({ onPick }: { onPick?: () => void }) {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const connected = state?.status === "Connected";
  const mode = state?.mode;
  if (mode !== "USB" && mode !== "LSB") return <span className="dim small">{T("Het TX-filter geldt voor USB en LSB.")}</span>;
  const lsb = mode === "LSB";
  const curLo = Math.min(Math.abs(state?.txFilterLowHz ?? 0), Math.abs(state?.txFilterHighHz ?? 0));
  const curHi = Math.max(Math.abs(state?.txFilterLowHz ?? 0), Math.abs(state?.txFilterHighHz ?? 0));
  return (
    <>
      {TX_FILTERS.map((f) => (
        <button
          key={f.label}
          disabled={!connected}
          className={`${f.lo === curLo && f.hi === curHi ? "on" : ""} ${f.lo < 100 ? "essb" : ""}`}
          title={f.title}
          onClick={() => {
            void (lsb ? engine.setTxFilter(-f.hi, -f.lo) : engine.setTxFilter(f.lo, f.hi));
            onPick?.();
          }}
        >
          {f.label}
        </button>
      ))}
    </>
  );
}


/** Webtoegang (browser): RX-audio hier afspelen. */
function WebListenBar() {
  const engine = useEngine();
  const st = useSignal(rxPlayer.status);
  const link = useSignal(engine.audioLink);
  const [vol, setVol] = useState(Math.round(rxPlayer.volume * 100));
  useEffect(() => () => rxPlayer.stop(), []);
  return (
    <div className="row web-listen">
      <button className={st.on ? "on" : ""} onClick={() => (st.on ? rxPlayer.stop() : void rxPlayer.start(engine))}>
        {st.on ? T("🔊 luisteren") : T("🔇 luisteren")}
      </button>
      <Slider
        label={T("volume")}
        min={0}
        max={100}
        value={vol}
        format={(v) => `${v} %`}
        onChange={(v) => {
          setVol(v);
          rxPlayer.setVolume(v / 100);
        }}
      />
      {st.on && (
        <span className="dim" title={T("Buffer in de browser: groeit bij haperingen, krimpt weer als het rustig is")}>
          {link.codec === "opus" ? T("Opus{0}", link.decoder ? ` (${link.decoder})` : "") : link.codec === "pcm" ? T("PCM") : ""} {link.kbps > 0 ? T("{0} kbit/s · ", link.kbps) : ""}
          {st.hold ? T("zenden: RX in de wacht · ") : ""}{T("buffer")}{" "}{Math.round(st.fillMs)} {T("ms · doel")}{" "}{Math.round(st.targetMs)} ms{st.underruns > 0 ? T(" · {0}× gehaperd", st.underruns) : ""}
        </span>
      )}
      {st.error && <span className="err">{st.error}</span>}
      <WebMicControls />
    </div>
  );
}

/** Webtoegang: microfoon van deze browser en PTT (vasthouden). */
function WebMicControls() {
  const engine = useEngine();
  const mic = useSignal(webMic.status);
  const { mox } = useSignal(engine.mox);
  const [gain, setGain] = useState(webMic.gainDb);
  const held = useRef(false);
  const release = () => {
    if (!held.current) return;
    held.current = false;
    void engine.setMox(false);
  };
  useEffect(() => {
    // zender nooit laten hangen: los bij wegklikken, tab verbergen of pagina sluiten
    const hide = () => document.visibilityState === "hidden" && release();
    const gone = () => {
      if (held.current) void fetch(`${engine.baseUrl}/api/tx/mox`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: false }) });
    };
    // spatiebalk = PTT (niet in een invoerveld)
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || typing(e) || !webMic.status.get().armed) return;
      e.preventDefault();
      held.current = true;
      void engine.setMox(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      release();
    };
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", gone);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", gone);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      release();
      webMic.disarm();
    };
  }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <span className="sep" />
      <button
        className={mic.armed ? "on" : ""}
        title={T("Microfoon van deze browser gebruiken om te zenden")}
        onClick={() => (mic.armed ? webMic.disarm() : void webMic.arm(engine))}
      >
        {T("🎤 microfoon")}
      </button>
      {mic.armed && (
        <>
          <span className="web-miclevel" title={T("Microfoonniveau (piek)")}>
            <span style={{ width: `${Math.min(100, mic.level * 100)}%` }} className={mic.level > 0.95 ? "clip" : ""} />
          </span>
          <Slider label={T("mic")} min={-20} max={20} value={gain} format={(v) => `${v > 0 ? "+" : ""}${v} dB`} onChange={(v) => { setGain(v); webMic.setGainDb(v); }} />
          <button
            className={`tx ptt ${mox ? "keyed" : ""}`}
            title={T("Vasthouden om te zenden (of de spatiebalk)")}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              held.current = true;
              void engine.setMox(true);
            }}
            onPointerUp={release}
            onPointerCancel={release}
            onContextMenu={(e) => e.preventDefault()}
          >
            {T("PTT")}
          </button>
          <span className="dim">{mic.codec === "opus" ? T("Opus") : T("PCM")}{mox && mic.sending ? T(" · zendt") : ""}</span>
        </>
      )}
      {mic.error && <span className="err">{mic.error}</span>}
    </>
  );
}

/** Voortgang van de FFTW-plannen (eerste start of na een DSP-update). */
function WisdomBanner() {
  const engine = useEngine();
  const w = useSignal(engine.wisdom);
  const t0 = useRef<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (w?.phase !== 1) {
      t0.current = null;
      return;
    }
    t0.current ??= Date.now();
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [w?.phase]);
  if (!w || (w.phase !== 1 && w.phase !== 3)) return null;
  if (w.phase === 3) return <div className="error">{T("DSP-voorbereiding (FFTW) mislukt: {0}", w.status)}</div>;
  const pct = Math.round(w.progress * 100);
  const sec = t0.current ? (Date.now() - t0.current) / 1000 : 0;
  // resterende tijd pas schatten als er genoeg voortgang is
  const left = w.progress > 0.05 && sec > 10 ? Math.round((sec / w.progress) * (1 - w.progress)) : null;
  return (
    <div className="wisdom-banner" title={w.status}>
      <div>
        <b>{T("DSP wordt voorbereid")}</b> <span className="dim">{T("— eenmalig na de eerste start of een update; de radio is daarna direct te gebruiken.")}</span>
      </div>
      <div className="wisdom-bar">
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="dim small">
        {T("ongeveer {0}%", pct)} · {wisdomStep(w.status)}
        {left !== null && ` · ${T("nog ca. {0}", left >= 90 ? `${Math.round(left / 60)} min` : `${left} s`)}`}
      </div>
    </div>
  );
}

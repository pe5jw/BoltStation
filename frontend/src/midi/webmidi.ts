// Web MIDI voor de webtoegang: dezelfde werking als de MIDI-kant van de desktop-app
// (src-tauri/src/midi), maar in de browser. Instellingen per browser (localStorage).
// Biedt dezelfde commando's en events, zodat Instellingen → MIDI en het TRX-venster
// niet hoeven te weten waar de MIDI vandaan komt.
//
// Werkt in Chrome/Edge (en Firefox na toestemming); niet in Safari.

import type { EngineClient } from "../engine/client";
import type { ControlType, EncoderSettings, MidiActionEvent, MidiBinding, MidiConfig, MidiControl, MidiMessage } from "./actions";

import { T } from "../i18n";
const KEY = "boltstation.webMidi";
const DEFAULT: MidiConfig = { enabled: true, device: null, pttMode: "hold", bindings: [] };

type Listener = (payload: unknown) => void;
const listeners = new Map<string, Set<Listener>>();
function emit(event: string, payload?: unknown) {
  listeners.get(event)?.forEach((l) => l(payload));
}
export function webMidiListen(event: string, cb: Listener): () => void {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event)!.add(cb);
  return () => listeners.get(event)?.delete(cb);
}

export const webMidiSupported = () => typeof navigator !== "undefined" && "requestMIDIAccess" in navigator;

// ── berichten ────────────────────────────────────────────────────────────

export function fromBytes(status: number, d1: number, d2: number): MidiMessage {
  const channel = (status & 0x0f) + 1;
  const hi = status & 0xf0;
  const kind = hi === 0x80 ? "noteOff" : hi === 0x90 ? "noteOn" : hi === 0xb0 ? "controlChange" : "other";
  return { kind, channel, number: d1 & 0x7f, value: d2 & 0x7f };
}
const isPress = (m: MidiMessage) => (m.kind === "noteOn" ? m.value > 0 : m.kind === "controlChange" ? m.value >= 64 : false);
const isRelease = (m: MidiMessage) =>
  m.kind === "noteOff" || (m.kind === "noteOn" && m.value === 0) || (m.kind === "controlChange" && m.value < 64);

function matches(c: MidiControl, m: MidiMessage) {
  return (
    m.channel === c.channel &&
    m.number === c.number &&
    (c.kind === "controlChange" ? m.kind === "controlChange" : m.kind === "noteOn" || m.kind === "noteOff")
  );
}
const controlFrom = (m: MidiMessage, type: ControlType): MidiControl => ({
  kind: m.kind === "controlChange" ? "controlChange" : "noteOn",
  channel: m.channel,
  number: m.number,
  type,
});

// ── encoders (zelfde regels als encoder.rs) ─────────────────────────────

export function decodeEncoder(e: EncoderSettings, value: number): number {
  let d: number;
  if (e.mode === "twosComplement") d = value === 0 ? 0 : value < 64 ? value : value - 128;
  else if (e.mode === "signedBit") d = value < 64 ? value : -(value - 64);
  else {
    const x = value - e.center;
    d = Math.abs(x) < 0.25 ? 0 : Math.sign(x) * Math.max(1, Math.round(Math.abs(x)));
  }
  return e.invert ? -d : d;
}

export function inferEncoder(right: number[], left: number[]): EncoderSettings | string {
  if (!right.length || !left.length) return T("Te weinig gegevens: draai de knop een paar klikjes rechtsom én linksom.");
  const near = (v: number[]) => v.every((x) => Math.abs(x - 64) <= 24);
  const rmin = Math.min(...right), rmax = Math.max(...right);
  const lmin = Math.min(...left), lmax = Math.max(...left);
  if (near(right) && near(left)) {
    if (rmin > lmax) return { mode: "offset", center: (rmin + lmax) / 2, invert: false };
    if (lmin > rmax) return { mode: "offset", center: (lmin + rmax) / 2, invert: true };
    return `Rechtsom (${rmin}–${rmax}) en linksom (${lmin}–${lmax}) overlappen. Is dit een gewone draaiknop (0–127)?`;
  }
  const low = (v: number[]) => v.every((x) => x >= 1 && x <= 63);
  const high = (v: number[]) => v.every((x) => x >= 64);
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  if (low(right) && high(left)) return { mode: avg(left) >= 96 ? "twosComplement" : "signedBit", center: 64, invert: false };
  if (low(left) && high(right)) return { mode: avg(right) >= 96 ? "twosComplement" : "signedBit", center: 64, invert: true };
  return `Onbekend patroon: rechtsom ${rmin}–${rmax}, linksom ${lmin}–${lmax}.`;
}

export function looksAbsolute(right: number[], left: number[]): boolean {
  const trend = (v: number[]) => {
    if (v.length < 3) return 0;
    let up = 0, down = 0;
    for (let i = 1; i < v.length; i++) {
      if (v[i] > v[i - 1]) up++;
      else if (v[i] < v[i - 1]) down++;
    }
    return (up - down) / (v.length - 1);
  };
  if (new Set(right).size < 3 || new Set(left).size < 3) return false;
  const r = trend(right), l = trend(left);
  return (r >= 0.6 && l <= -0.6) || (r <= -0.6 && l >= 0.6);
}

// ── toestand ─────────────────────────────────────────────────────────────

interface Learn {
  action: string;
  phase: "button" | "right" | "left";
  control: MidiControl | null;
  right: number[];
  left: number[];
  started: number;
  lastMsg: number | null;
}

let access: MIDIAccess | null = null;
let input: MIDIInput | null = null;
let error: string | null = null;
let learn: Learn | null = null;
let txTouched = false;
let engineRef: EngineClient | null = null;
const knobLast = new Map<string, number>();
let config: MidiConfig = loadConfig();
let ticker = 0;

function loadConfig(): MidiConfig {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "");
    return { ...DEFAULT, ...v, bindings: Array.isArray(v.bindings) ? v.bindings : [] };
  } catch {
    return { ...DEFAULT };
  }
}
function saveConfig() {
  try {
    localStorage.setItem(KEY, JSON.stringify(config));
  } catch {
    /* niet erg */
  }
}

async function ensureAccess(): Promise<MIDIAccess | null> {
  if (access) return access;
  if (!webMidiSupported()) {
    error = T("Deze browser heeft geen Web MIDI (gebruik Chrome of Edge).");
    return null;
  }
  try {
    access = await navigator.requestMIDIAccess({ sysex: false });
    access.onstatechange = () => {
      emit("midi-status");
      // apparaat weg terwijl het open was: zender uit
      if (input && input.state === "disconnected") lost();
      // gewenst apparaat (weer) aangesloten
      if (!input) void reopen();
    };
    return access;
  } catch (e) {
    error = `Geen toegang tot MIDI: ${e instanceof Error ? e.message : e}`;
    return null;
  }
}

function devices(): string[] {
  if (!access) return [];
  return [...access.inputs.values()].filter((i) => i.state !== "disconnected").map((i) => i.name ?? i.id);
}

async function reopen() {
  const want = config.enabled ? config.device : null;
  if (input && (input.name ?? input.id) === want && input.state !== "disconnected") return;
  if (input) {
    input.onmidimessage = null;
    void input.close().catch(() => {});
    input = null;
  }
  if (!want) {
    error = null;
    emit("midi-status");
    return;
  }
  const a = await ensureAccess();
  if (!a) {
    emit("midi-status");
    return;
  }
  const found = [...a.inputs.values()].find((i) => (i.name ?? i.id) === want && i.state !== "disconnected");
  if (!found) {
    error = T("apparaat niet gevonden");
    emit("midi-status");
    return;
  }
  try {
    await found.open();
    found.onmidimessage = (ev) => {
      const d = ev.data;
      if (!d || d.length < 2) return;
      const st = d[0];
      if (st >= 0xf0) return; // systeem/realtime
      onMessage(fromBytes(st, d[1], d.length > 2 ? d[2] : 0));
    };
    input = found;
    error = null;
  } catch (e) {
    error = `kan niet openen: ${e}`;
  }
  emit("midi-status");
}

function safetyOff(why: string) {
  if (!txTouched) return;
  txTouched = false;
  const e = engineRef;
  if (e) {
    void e.setMox(false);
    void e.setTun(false);
  }
  emit("midi-safety", why);
}

function lost() {
  safetyOff(T("MOX/TUNE uit: MIDI-apparaat weg"));
  if (input) input.onmidimessage = null;
  input = null;
  error = T("MIDI-apparaat losgekoppeld");
  emit("midi-status");
}

function onMessage(m: MidiMessage) {
  emit("midi-message", m);
  if (learn) {
    learnMessage(m);
    return;
  }
  const b = config.bindings.find((x) => matches(x.control, m));
  if (!b) return;
  // seinsleutel via MIDI werkt alleen in de desktop-app (directe keyer)
  if (b.action === "cw.key" || b.action === "cw.dot" || b.action === "cw.dash") return;
  let ev: MidiActionEvent | null = null;
  if (b.control.type === "encoder" && m.kind === "controlChange") {
    const steps = Math.max(-10, Math.min(10, decodeEncoder(b.encoder ?? { mode: "offset", center: 64, invert: false }, m.value)));
    if (steps === 0) return;
    ev = { action: b.action, event: "turn", steps, value: m.value };
  } else if (b.control.type === "knob" && m.kind === "controlChange") {
    const k = `${m.channel}/${m.number}`;
    const prev = knobLast.get(k);
    knobLast.set(k, m.value);
    let delta = prev === undefined ? 0 : m.value - prev;
    if (b.encoder?.invert) delta = -delta;
    ev = { action: b.action, event: "value", steps: delta, value: m.value };
  } else {
    const event = isPress(m) ? "press" : isRelease(m) ? "release" : null;
    if (!event) return;
    if (event === "press" && (b.action === "ptt" || b.action === "mox" || b.action === "tune")) txTouched = true;
    if (b.action === "ptt") {
      if (config.pttMode === "hold") ev = { action: "ptt", event: event === "press" ? "on" : "off", steps: 0, value: m.value };
      else if (event === "press") ev = { action: "ptt", event: "toggle", steps: 0, value: m.value };
      else return;
    } else ev = { action: b.action, event, steps: 0, value: m.value };
  }
  emit("midi-action", ev);
}

function learnMessage(m: MidiMessage) {
  const l = learn;
  if (!l) return;
  if (l.phase === "button" && isPress(m)) {
    finish({ action: l.action, control: controlFrom(m, "button") }, null);
    return;
  }
  if ((l.phase === "right" || l.phase === "left") && m.kind === "controlChange") {
    l.control ??= controlFrom(m, "encoder");
    if (!matches(l.control, m)) return;
    const list = l.phase === "right" ? l.right : l.left;
    list.push(m.value);
    l.lastMsg = performance.now();
    emit("midi-learn", { state: "progress", action: l.action, message: `${l.phase === "right" ? "Rechtsom" : "Linksom"}: ${list.slice(-12).join(" ")}` });
  }
}

function learnTick() {
  const l = learn;
  if (!l) return;
  if (performance.now() - l.started > 20_000) {
    finish(null, l.phase === "button" ? T("Geen knop ontvangen.") : T("Te weinig ontvangen van de knop."));
    return;
  }
  if (!l.lastMsg || performance.now() - l.lastMsg < 700) return;
  if (l.phase === "right" && l.right.length >= 3) {
    l.phase = "left";
    l.lastMsg = null;
    emit("midi-learn", { state: "progress", action: l.action, message: T("Goed. Draai nu een paar klikjes LINKSOM…") });
  } else if (l.phase === "left" && l.left.length >= 3 && l.control) {
    const enc = inferEncoder(l.right, l.left);
    if (typeof enc !== "string") finish({ action: l.action, control: { ...l.control, type: "encoder" }, encoder: enc }, null);
    else if (looksAbsolute(l.right, l.left)) {
      const invert = l.right.length > 1 && l.right[l.right.length - 1] < l.right[0];
      finish({ action: l.action, control: { ...l.control, type: "knob" }, encoder: { mode: "offset", center: 64, invert } }, null);
    } else finish(null, enc);
  }
}

function finish(b: MidiBinding | null, failure: string | null) {
  const l = learn;
  learn = null;
  window.clearInterval(ticker);
  ticker = 0;
  if (!l) return;
  if (b) {
    const what = b.control.type === "button" ? "knop" : b.control.type === "encoder" ? "encoder" : "draaiknop/schuif";
    const addr = b.control.kind === "controlChange" ? "CC" : "Noot";
    setBinding(b);
    emit("midi-learn", { state: "done", action: l.action, message: `Gekoppeld: ${addr} ${b.control.number} · kanaal ${b.control.channel} · ${what}` });
    emit("midi-config");
  } else emit("midi-learn", { state: "failed", action: l.action, message: failure ?? T("Leren mislukt.") });
}

function setBinding(b: MidiBinding) {
  const same = (x: MidiBinding) => x.control.kind === b.control.kind && x.control.channel === b.control.channel && x.control.number === b.control.number;
  config = { ...config, bindings: [...config.bindings.filter((x) => x.action !== b.action && !same(x)), b] };
  saveConfig();
}

function status() {
  return { open: input ? (input.name ?? input.id) : null, error, learning: learn?.action ?? null };
}

/** Zelfde commando's als de desktop-app (midi_*). */
export async function webMidiCall<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  switch (cmd) {
    case "midi_devices":
      await ensureAccess();
      return devices() as T;
    case "midi_config":
      return structuredClone(config) as T;
    case "midi_status":
      return status() as T;
    case "midi_set_config": {
      const next = args?.config as MidiConfig;
      const deviceChanged = next.device !== config.device || next.enabled !== config.enabled;
      config = { ...DEFAULT, ...next };
      saveConfig();
      if (deviceChanged) safetyOff(T("MOX/TUNE uit: ander MIDI-apparaat"));
      await reopen();
      emit("midi-config");
      return status() as T;
    }
    case "midi_learn": {
      const action = String(args?.action ?? "");
      const turn = !!args?.turn;
      if (!input) {
        emit("midi-learn", { state: "failed", action, message: T("Kies eerst een MIDI-apparaat.") });
        return undefined as T;
      }
      learn = { action, phase: turn ? "right" : "button", control: null, right: [], left: [], started: performance.now(), lastMsg: null };
      window.clearInterval(ticker);
      ticker = window.setInterval(learnTick, 200);
      emit("midi-learn", { state: "progress", action, message: turn ? T("Draai de knop een paar klikjes RECHTSOM…") : T("Druk op de knop van je controller…") });
      return undefined as T;
    }
    case "midi_cancel_learn":
      learn = null;
      window.clearInterval(ticker);
      ticker = 0;
      return undefined as T;
  }
  throw new Error(`onbekend MIDI-commando ${cmd}`);
}

/** In het TRX-venster: MIDI openen en de zender uitzetten als de pagina sluit. */
export async function startWebMidi(engine: EngineClient) {
  engineRef = engine;
  window.addEventListener("pagehide", () => {
    if (txTouched) void fetch(`${engine.baseUrl}/api/tx/mox`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: false }) });
  });
  if (config.enabled && config.device) await reopen();
}

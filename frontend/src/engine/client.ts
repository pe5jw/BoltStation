// Verbinding met de lokale station-engine: REST (JSON) + WebSocket (binair).
// Uitsluitend 127.0.0.1 — er gaat niets naar buiten.

import { parseWisdomFrame, type WisdomState } from "./wisdom";
import { loadCodec, opusRequestFrame, OpusRxDecoder } from "./opus";
import { parseFrame, audioStreamRequest, displayStreamRequest, type CwDecoded, type DisplayFrame, type PsMeters, type RxMeters, type TxMeters } from "./wire";

export type RxMode =
  | "LSB" | "USB" | "CWL" | "CWU" | "AM" | "FM" | "SAM" | "DSB" | "DIGL" | "DIGU" | "FreeDv";

export const MODES: RxMode[] = ["LSB", "USB", "CWL", "CWU", "AM", "FM", "SAM", "DSB", "DIGL", "DIGU"];

/** Subset van StateDto (GET /api/state) die de frontend nu gebruikt. */
/** RX-leveler-profiel van de engine (/api/rx/leveler/config). */
export interface RxLevelerConfig {
  mode: "Auto" | "Custom";
  targetRmsDb: number; // −30…−6
  maxBoostDb: number; // 0…24
  attackMs: number; // tijd van 0 naar max. ophoging, 20…2000
  releaseMs: number; // tijd van max. ophoging terug naar 0, 20…5000
  hangMs: number; // geheugen over spraakpauzes, 0…2000
}

export interface EngineState {
  status: "Disconnected" | "Connecting" | "Connected" | "Error";
  endpoint: string | null;
  vfoHz: number;
  mode: RxMode;
  filterLowHz: number;
  filterHighHz: number;
  /** zendfilter (Hz, met teken zoals het filter) */
  txFilterLowHz?: number;
  txFilterHighHz?: number;
  /** CW-toonhoogte; in CW staat de VFO op de draaggolf en ligt de LO ernaast */
  cwPitchHz?: number;
  dexp?: DexpConfig | null;
  rxFilterPhase?: FilterPhase;
  txFilterPhase?: FilterPhase;
  rxFilterWindow?: string | number;
  txFilterWindow?: string | number;
  /** split: zenden op SplitTxHz i.p.v. de VFO */
  splitEnabled?: boolean;
  splitTxHz?: number;
  sampleRate: number;
  zoomLevel: number;
  attenDb: number;
  drivePct?: number;
  micGainDb?: number;
  rxAfGainDb?: number;
  rxLevelerEnabled?: boolean;
  rxLeveler?: RxLevelerConfig | null;
  /** TX-monitor (MON): je eigen zendaudio horen; zolang aan is het RX-geluid stil. */
  txMonitorEnabled?: boolean;
  agcTopDb?: number;
  autoAgcEnabled?: boolean;
  agc?: AgcConfig;
  cfc?: CfcConfig | null;
  nr?: NrConfig | null;
  autoAttEnabled?: boolean;
  attOffsetDb?: number;
  adcOverloadWarning?: boolean;
  driveMaxPct?: number;
  tunePct?: number;
  /** PureSignal (voorvervorming van het zendsignaal) */
  psEnabled?: boolean;
  psAuto?: boolean;
  psSingle?: boolean;
  psAutoAttenuate?: boolean;
  psMemoryCorrection?: boolean;
  psMoxDelaySec?: number;
  psLoopDelaySec?: number;
  psAmpDelayNs?: number;
  psHwPeak?: number;
  psHwPeakDefault?: number;
  psTxFeedbackAttenuationDb?: number;
  psTxFeedbackAttenuationDbMin?: number;
  psCorrecting?: boolean;
  psCalibrationStalled?: boolean;
  twoToneEnabled?: boolean;
  wdspNr3RnnrAvailable?: boolean;
  nr3ModelName?: string | null;
}

/** Ruisonderdrukking. Anr = NR1, Emnr = NR2, Rnnr = NR3, Sbnr = NR4. */
export type NrMode = "Off" | "Anr" | "Emnr" | "Rnnr" | "Sbnr" | "Nnr";
export type NbMode = "Off" | "Nb1" | "Nb2";

/** Zoals de engine (NrConfig): null = standaardwaarde van de engine. */
export interface NrConfig {
  nrMode: NrMode;
  anfEnabled: boolean;
  snbEnabled: boolean;
  nbpNotchesEnabled: boolean;
  nbMode: NbMode;
  /** 0…100 (Thetis-schaal, standaard 20) */
  nbThreshold: number;
  emnrPost2Run?: boolean | null;
  emnrPost2Factor?: number | null;
  emnrPost2Nlevel?: number | null;
  emnrPost2Rate?: number | null;
  emnrPost2Taper?: number | null;
  nr4ReductionAmount?: number | null;
  nr4SmoothingFactor?: number | null;
  nr4WhiteningFactor?: number | null;
  nr4NoiseRescale?: number | null;
  nr4PostFilterThreshold?: number | null;
  nr4NoiseScalingType?: number | null;
  nr4Position?: number | null;
  emnrGainMethod?: number | null;
  emnrNpeMethod?: number | null;
  emnrAeRun?: boolean | null;
  /** NNR-netwerk: 0 = Standard, 1 = Premium (CW-variant kiest de engine zelf) */
  nnrModel?: number | null;
  [k: string]: unknown;
}

/** Handmatige notch: absolute RF-frequentie en breedte in Hz. */
export interface Notch {
  centerHz: number;
  widthHz: number;
  active: boolean;
  source?: string | null;
}

/** PA-instellingen per band. HL2: paGainDb = uitgang in % (0…100). OC = bits pin 1…7. */
export interface PaBand {
  band: string;
  paGainDb: number;
  disablePa: boolean;
  ocTx: number;
  ocRx: number;
  autoOcMask: number;
  ocDxTx: number;
  ocDxRx: number;
  ocTune: number;
  ocFollowIfBand?: boolean | null;
}
export interface PaSettings {
  global: { paEnabled: boolean; paMaxPowerWatts: number; paCalibrationSafetyPercent: number };
  bands: PaBand[];
}
export interface SupplyVolts { supported: boolean; available: boolean; volts: number | null }
export interface PaThermal { supportsTemperatureTelemetry: boolean; temperatureAvailable: boolean; tempC: number | null; warningTempC: number; criticalTempC: number; status: string }

/**
 * Doorlaatband in absolute RF-frequenties. In CW leest de VFO de draaggolf van het
 * signaal en ligt de LO een toonhoogte ernaast (CWU: eronder, CWL: erboven); de
 * filtergrenzen zijn audio-offsets ten opzichte van die LO.
 */
export function passbandHz(s: Pick<EngineState, "vfoHz" | "mode" | "filterLowHz" | "filterHighHz" | "cwPitchHz">) {
  const pitch = s.cwPitchHz ?? 600;
  const lo = s.mode === "CWU" ? s.vfoHz - pitch : s.mode === "CWL" ? s.vfoHz + pitch : s.vfoHz;
  return { low: lo + s.filterLowHz, high: lo + s.filterHighHz };
}

/** DEXP (downward expander / ruispoort op de microfoon), zoals de engine hem kent. */
export interface DexpConfig {
  enabled: boolean;
  thresholdDbv: number;
  attackMs: number;
  holdMs: number;
  releaseMs: number;
  expansionDb: number;
  hysteresisDb: number;
  detectorTauMs: number;
  sideChannelFilterEnabled: boolean;
  sideChannelLowHz: number;
  sideChannelHighHz: number;
  lookAheadEnabled: boolean;
  lookAheadMs: number;
}
export const DEFAULT_DEXP: DexpConfig = {
  enabled: false,
  thresholdDbv: -20,
  attackMs: 2,
  holdMs: 500,
  releaseMs: 100,
  expansionDb: 10,
  hysteresisDb: 2,
  detectorTauMs: 20,
  sideChannelFilterEnabled: true,
  sideChannelLowHz: 500,
  sideChannelHighHz: 1500,
  lookAheadEnabled: true,
  lookAheadMs: 60,
};

export const NOTCH_DEFAULT_WIDTH = 100;

export const DEFAULT_NR: NrConfig = {
  nrMode: "Off",
  anfEnabled: false,
  snbEnabled: false,
  nbpNotchesEnabled: false,
  nbMode: "Off",
  nbThreshold: 20,
};

export interface AudioDevice {
  id: string;
  name: string;
  isDefault: boolean;
}

/** GET /api/audio/devices (subset). Device-id null = standaardapparaat van het OS. */
export interface AudioDevices {
  supported: boolean;
  inputDeviceId: string | null;
  outputDeviceId: string | null;
  activeInputDeviceId: string | null;
  activeOutputDeviceId: string | null;
  inputs: AudioDevice[];
  outputs: AudioDevice[];
  error: string | null;
  inputChannels: number | null;
  inputChannel: number | null;
  backend: string;
  availableBackends: string[] | null;
  asioDrivers: { id: string; name: string }[] | null;
  asioDriverId: string | null;
  asioInputs: { index: number; name: string }[] | null;
  asioOutputs: { index: number; name: string }[] | null;
  asioInputChannel: number;
  asioOutputChannel: number;
  asioError: string | null;
}

export interface AudioDevicesUpdate {
  inputDeviceId: string | null;
  outputDeviceId: string | null;
  inputChannel?: number;
  backend?: string;
  asioDriverId?: string | null;
  asioInputChannel?: number;
  asioOutputChannel?: number;
}

export interface RxEq {
  enabled: boolean;
  preampDb: number;
  lowDb: number;
  midDb: number;
  highDb: number;
}

export interface TxEq {
  enabled: boolean;
  preampDb: number;
  frequenciesHz: number[];
  gainsDb: number[];
}

export interface CfcConfig {
  enabled: boolean;
  postEqEnabled: boolean;
  preCompDb: number;
  prePeqDb: number;
  bands: { freqHz: number; compLevelDb: number; postGainDb: number }[];
  fftSize?: number;
}

export type AgcMode = "Fixed" | "Long" | "Slow" | "Med" | "Fast" | "Custom";
export const AGC_MODES: AgcMode[] = ["Fixed", "Long", "Slow", "Med", "Fast", "Custom"];

/** Zoals de engine: null = waarde van het gekozen profiel. */
export interface AgcConfig {
  mode: AgcMode;
  slope: number | null;
  decayMs: number | null;
  hangMs: number | null;
  hangThreshold: number | null;
  fixedGainDb: number | null;
}

export interface DiscoveredRadio {
  ipAddress: string;
  boardId: string;
  firmwareVersion: string;
  busy: boolean;
  macAddress?: string;
}

export interface FirewallStatus {
  supported: boolean;
  canApply: boolean;
  ruleName: string;
  programPath: string | null;
  rulePresent: boolean | null;
  ruleMatchesProgram: boolean | null;
  message: string;
}

export interface EngineLog {
  engineVersion: string;
  logPath: string;
  recentLines: string[];
}

/** RX-EQ zit niet in de opslag van de engine; de app bewaart hem en zet hem terug. */
export const RX_EQ_KEY = "boltstation.rxEq";

type Listener = () => void;

/** Klein reactief store-object; React leest het via useSyncExternalStore. */
export type FilterPhase = "Linear" | "Minimum";

/** Een DX-spot van een TCI-programma. */
export interface SpotInfo {
  call: string;
  mode: string;
  freqHz: number;
  color: string;
  comment: string | null;
  source: string;
  spotter: string | null;
  ageS: number;
}
export interface SpotsReply {
  seq: number;
  changed: boolean;
  spots: SpotInfo[];
}

/** RTTY-instellingen van de engine-generator (zelfde als de TCI rtty_*-commando's). */
export interface EngineRttySettings {
  baud: number;
  shiftHz: number;
  reverse: boolean;
  stopBits: number;
  uos: boolean;
  fill: "Mark" | "Space" | "Ltrs";
  startCrlf: boolean;
  idleTimeoutS: number;
}
export interface EngineRttyStatus {
  active: boolean;
  owner: string | null;
  phase: string;
  queuedChars: number;
  centerHz: number;
  settings: EngineRttySettings;
  lastError: string | null;
}

/** IQ-spectrum van de engine (GET /api/display/bandwidth-spectrum). */
export interface BandwidthSpectrum {
  available: boolean;
  source?: string;
  receiverIndex?: number;
  /** dB-waarden van laag naar hoog */
  bins: number[];
  width: number;
  /** Hz van het midden van de bins t.o.v. de VFO */
  centerHz: number;
  carrierHz: number;
  mode?: string;
  hzPerBin: number;
  seq?: number;
  ageMs?: number;
}

export class Signal<T> {
  private listeners = new Set<Listener>();
  constructor(private value: T) {}
  get = () => this.value;
  set(v: T) {
    this.value = v;
    this.listeners.forEach((l) => l());
  }
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

export type LinkState = "offline" | "connecting" | "online";

export class EngineClient {
  readonly link = new Signal<LinkState>("offline");
  readonly state = new Signal<EngineState | null>(null);
  /** handmatige notches (GET /api/rx/notches), gedeeld via de engine tussen vensters */
  readonly notches = new Signal<Notch[]>([]);
  private notchesJson = "[]";
  readonly rxMeters = new Signal<RxMeters | null>(null);
  readonly txMeters = new Signal<TxMeters | null>(null);
  readonly psMeters = new Signal<PsMeters | null>(null);
  readonly mox = new Signal({ mox: false, tun: false });
  /** wat de engine zelf het laatst meldde; `mox` loopt daar bij een druk op de knop even op vooruit */
  private engineMox = { mox: false, tun: false };
  /** FFTW-wisdom van de engine (voortgang bij de eerste start) */
  readonly wisdom = new Signal<WisdomState | null>(null);
  private cwListeners = new Set<(f: CwDecoded) => void>();
  private cwTarget: { locked: boolean; hz: number } = { locked: false, hz: 0 };
  private cwRequestFrame() {
    const on = this.cwListeners.size > 0;
    if (!on) return new Uint8Array([0x25, 0]);
    const b = new Uint8Array([0x25, 1, this.cwTarget.locked ? 1 : 0, 0, 0]);
    new DataView(b.buffer).setUint16(3, this.cwTarget.hz, true);
    return b;
  }
  /** CW-decoder van de engine (alleen bij CWU/CWL). Aan zolang er luisteraars zijn. */
  onCwDecode(l: (f: CwDecoded) => void): () => void {
    this.cwListeners.add(l);
    if (this.cwListeners.size === 1 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(this.cwRequestFrame());
    return () => {
      this.cwListeners.delete(l);
      if (this.cwListeners.size === 0 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(this.cwRequestFrame());
    };
  }
  /** Toon vastzetten (hz 200…3000) of de CW-pitch volgen (locked=false, hz=0). */
  setCwDecoderTone(locked: boolean, hz = 0) {
    this.cwTarget = { locked, hz: locked ? Math.max(200, Math.min(3000, Math.round(hz))) : 0 };
    if (this.cwListeners.size > 0 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(this.cwRequestFrame());
  }
  private audioListeners = new Set<(samples: Float32Array, rate: number) => void>();
  private opusRx: OpusRxDecoder | null = null;
  /** ontvangen audio: soort en datasnelheid (kbit/s), elke seconde bijgewerkt */
  readonly audioLink = new Signal<{ codec: "pcm" | "opus" | null; kbps: number; decoder: string | null }>({ codec: null, kbps: 0, decoder: null });
  private audioBytes = 0;
  private audioT0 = 0;
  private countAudio(n: number, codec: "pcm" | "opus") {
    const now = performance.now();
    if (!this.audioT0) this.audioT0 = now;
    this.audioBytes += n;
    if (now - this.audioT0 >= 1000) {
      this.audioLink.set({ codec, kbps: Math.round((this.audioBytes * 8) / (now - this.audioT0)), decoder: codec === "opus" ? (this.opusRx?.kind ?? null) : null });
      this.audioBytes = 0;
      this.audioT0 = now;
    }
  }
  /** Codec-instelling (webtoegang) opnieuw naar de engine sturen. */
  sendCodec() {
    if (!isTauri() && this.ws?.readyState === WebSocket.OPEN) this.ws.send(opusRequestFrame(loadCodec()));
  }
  /** Ontvangen audio (na demodulatie) voor decoders. Vraagt de engine om de audiostroom zolang er luisteraars zijn. */
  onRxAudio(l: (samples: Float32Array, rate: number) => void): () => void {
    this.audioListeners.add(l);
    if (!this.wsAudio) {
      // verbinding is geopend met audio=0: opnieuw verbinden zodat de engine audio mag sturen
      this.wsAudio = true;
      this.reconnectNow();
    } else if (this.audioListeners.size === 1 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(audioStreamRequest(true));
    return () => {
      this.audioListeners.delete(l);
      if (this.audioListeners.size === 0 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(audioStreamRequest(false));
    };
  }
  readonly lastError = new Signal<string | null>(null);
  /** waarom /api/state niet lukt (netwerk/CORS/HTTP), null als het werkt */
  readonly reachError = new Signal<string | null>(null);

  private displayListeners = new Set<(f: DisplayFrame) => void>();
  private ws: WebSocket | null = null;
  private pollTimer: number | undefined;
  private reconnectTimer: number | undefined;
  private stopped = false;

  constructor(readonly baseUrl: string) {}

  /** Deze verbinding mag RX-audio ontvangen (nodig voor decoders zoals RTTY). */
  private wsAudio = false;

  get wsUrl() {
    // audio=0: geluid gaat via de native audio-uitgang van de engine, niet via de WebSocket.
    // Zonder audio=0 stuurt de engine wel audio, maar alleen als erom gevraagd wordt (0x21).
    return this.baseUrl.replace(/^http/, "ws") + (this.wsAudio ? "/ws" : "/ws?audio=0");
  }

  private onCodec = () => this.sendCodec();
  start() {
    this.stopped = false;
    window.addEventListener("boltstation-webcodec", this.onCodec);
    this.openSocket();
    this.pollState();
    this.pollTimer = window.setInterval(() => this.pollState(), 1000);
  }

  stop() {
    window.removeEventListener("boltstation-webcodec", this.onCodec);
    this.stopped = true;
    window.clearInterval(this.pollTimer);
    window.clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }

  /**
   * Panadapter-/watervalbeelden. De engine stuurt ze alleen naar vensters die
   * erom vragen: zonder luisteraars (Log, Decoder, Instellingen) niet, want dat
   * kost de engine per venster ~30 beelden per seconde aan werk.
   */
  onDisplay(cb: (f: DisplayFrame) => void) {
    this.displayListeners.add(cb);
    if (this.displayListeners.size === 1 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(displayStreamRequest(true));
    return () => {
      this.displayListeners.delete(cb);
      if (this.displayListeners.size === 0 && this.ws?.readyState === WebSocket.OPEN) this.ws.send(displayStreamRequest(false));
    };
  }

  private reconnectNow() {
    const old = this.ws;
    if (!old || this.stopped) return;
    old.onclose = null;
    old.close();
    this.ws = null;
    window.clearTimeout(this.reconnectTimer);
    this.openSocket();
  }

  private openSocket() {
    this.link.set("connecting");
    const ws = new WebSocket(this.wsUrl);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      this.link.set("online");
      // webtoegang: RX-audio als Opus (vóór het audioverzoek, zodat het eerste blok al klopt)
      if (!isTauri()) ws.send(opusRequestFrame(loadCodec()));
      ws.send(audioStreamRequest(this.audioListeners.size > 0));
      if (this.cwListeners.size > 0) ws.send(this.cwRequestFrame());
      ws.send(displayStreamRequest(this.displayListeners.size > 0));
      this.restoreRxEq();
    };
    ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer) || ev.data.byteLength === 0) return;
      const b0 = new Uint8Array(ev.data, 0, 1)[0];
      if (b0 === 0xb1) {
        // Opus-RX (engine-patch 09): [0xB1][rxId][seq u32][pakket]
        this.countAudio(ev.data.byteLength, "opus");
        if (ev.data.byteLength > 6 && new Uint8Array(ev.data, 1, 1)[0] === 0) {
          this.opusRx ??= new OpusRxDecoder((s) => this.audioListeners.forEach((l) => l(s, 48_000)));
          this.opusRx.push(new Uint8Array(ev.data, 6));
        }
        return;
      }
      if (b0 === 0x15) {
        const w = parseWisdomFrame(ev.data);
        if (w) this.wisdom.set(w);
        return;
      }
      const fr = parseFrame(ev.data);
      switch (fr.kind) {
        case "display":
          this.displayListeners.forEach((l) => l(fr.f));
          break;
        case "rxMeters":
          if (fr.f.rxId === 0) this.rxMeters.set(fr.f);
          break;
        case "txMeters":
          this.txMeters.set(fr.f);
          break;
        case "psMeters":
          this.psMeters.set(fr.f);
          break;
        case "mox":
          this.engineMox = fr.f;
          this.mox.set(fr.f);
          break;
        case "cwText":
          if (fr.f.receiver === 0) this.cwListeners.forEach((l) => l(fr.f));
          break;
        case "audio":
          this.countAudio(ev.data.byteLength, "pcm");
          if (fr.f.rxId === 0) this.audioListeners.forEach((l) => l(fr.f.samples, fr.f.rate));
          break;
        case "vfo": {
          const s = this.state.get();
          if (s && fr.f.receiver === 0) this.state.set({ ...s, vfoHz: fr.f.vfoHz });
          break;
        }
      }
    };
    ws.onclose = () => {
      this.ws = null;
      this.link.set("offline");
      // Engine weg = niet meer aan het zenden; een nieuwe engine meldt dat bij het verbinden niet zelf.
      this.engineMox = { mox: false, tun: false };
      this.mox.set(this.engineMox);
      if (!this.stopped) this.reconnectTimer = window.setTimeout(() => this.openSocket(), 1500);
    };
    this.ws = ws;
  }

  /** Na (her)start van de engine: opgeslagen RX-EQ terugzetten. */
  private restoreRxEq() {
    try {
      const saved = localStorage.getItem(RX_EQ_KEY);
      if (saved) void this.post("/api/rx/eq", JSON.parse(saved));
    } catch {
      /* niets opgeslagen of ongeldige waarde */
    }
  }

  private async pollState() {
    try {
      this.state.set(await this.get<EngineState>("/api/state"));
      if (this.reachError.get()) this.reachError.set(null);
      this.applyNotches(await this.get<Notch[]>("/api/rx/notches").catch(() => null));
    } catch (e) {
      this.reachError.set(e instanceof Error ? e.message : String(e));
    }
  }

  // ── REST ──────────────────────────────────────────────────────────────
  async get<T>(path: string): Promise<T> {
    const r = await fetch(this.baseUrl + path);
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.json() as Promise<T>;
  }

  /** PUT; gooit bij een fout de melding van de engine. */
  async put<T = unknown>(path: string, body: unknown): Promise<T> {
    const r = await fetch(this.baseUrl + path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(data?.error ?? `${path}: HTTP ${r.status}`);
    return data as T;
  }

  async post<T = unknown>(path: string, body?: unknown): Promise<T | null> {
    try {
      const r = await fetch(this.baseUrl + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await r.text();
      const data = text ? JSON.parse(text) : null;
      if (!r.ok) throw new Error(data?.error ?? `${path}: HTTP ${r.status}`);
      this.lastError.set(null);
      return data as T;
    } catch (e) {
      this.lastError.set(e instanceof Error ? e.message : String(e));
      return null;
    }
  }

  // ── Radio-commando's ──────────────────────────────────────────────────
  discover = () => this.get<DiscoveredRadio[]>("/api/radios");
  probe = (ip: string) => this.get<DiscoveredRadio>(`/api/radios/probe?ip=${encodeURIComponent(ip)}`);
  /** boardId 6 = Hermes-Lite 2; zo weet de engine wat hij heeft, ook als hij de radio niet zelf kan vinden. */
  /** force = radio overnemen als een ander programma hem nog vasthoudt. */
  connect = (ip: string, sampleRate = 48_000, force = false) =>
    this.post("/api/connect", { endpoint: `${ip}:1024`, sampleRate, boardId: 6, force });

  firewallStatus = () => this.get<FirewallStatus>("/api/system/windows-firewall");
  firewallAllow = () => this.post<{ applied: boolean; message: string }>("/api/system/windows-firewall/allow");
  engineLog = (lines = 300) => this.get<EngineLog>(`/api/diagnostics/engine-log?lines=${lines}`);
  disconnect = () => this.post("/api/disconnect");

  setVfo = (hz: number, receiver = 0) => {
    const s = this.state.get();
    if (s && receiver === 0) this.state.set({ ...s, vfoHz: hz }); // optimistisch
    return this.post("/api/vfo", { hz: Math.round(hz), receiver });
  };
  setMode = (mode: RxMode, receiver = 0) => this.post("/api/mode", { mode, receiver });
  setFilter = (low: number, high: number) => this.post("/api/bandwidth", { low, high });
  /** DX-spots die TCI-programma's (BoltCluster, een logger) naar de engine sturen (patch 16). */
  spotsGet = (since: number) => this.get<SpotsReply>(`/api/boltstation/spots?since=${since}`);
  /** Klik op een spot: de engine meldt het aan de TCI-programma's (clicked_on_spot). */
  spotClick = (call: string, freqHz: number) => this.post("/api/boltstation/spots/click", { call, freqHz });
  /** RTTY uit de engine (patch 15): tekst in de wachtrij, zender gaat vanzelf aan. */
  rttySend = (body: { text: string; centerHz: number; settings: EngineRttySettings }) =>
    this.post<EngineRttyStatus>("/api/boltstation/rtty/send", body);
  rttyStop = (how: "stop" | "drain" | "abort") => this.post<EngineRttyStatus>("/api/boltstation/rtty/stop", { how });
  rttyStatus = () => this.get<EngineRttyStatus>("/api/boltstation/rtty");
  /** IQ-spectrum rond de VFO (Hz-offsets), uit de engine; los van het audiofilter. */
  bandwidthSpectrum = (minOffsetHz: number, maxOffsetHz: number, receiver = 0) =>
    this.get<BandwidthSpectrum>(`/api/display/bandwidth-spectrum?receiver=${receiver}&tx=false&minOffsetHz=${minOffsetHz}&maxOffsetHz=${maxOffsetHz}`);
  setTxFilter = (lowHz: number, highHz: number) => this.post("/api/tx-filter", { lowHz, highHz });
  setZoom = (level: number, centerHz?: number) => this.post("/api/rx/zoom", { level, centerHz });
  // Optimistisch bijwerken: een volgende druk (MIDI aan/uit) ziet meteen de nieuwe stand;
  // de MOX-melding van de engine bevestigt of corrigeert daarna.
  /**
   * Zenden tijdelijk geblokkeerd (bv. tijdens de breedband-analyse): reden of null.
   * MOX/TUNE en TX-audio uit BoltStation weigeren dan; zendt iets anders (TCI), dan zet BoltStation MOX meteen weer uit.
   */
  readonly txLock = new Signal<string | null>(null);
  setMox = (on: boolean) => this.key("mox", on);
  setTun = (on: boolean) => this.key("tun", on);
  private async key(what: "mox" | "tun", on: boolean) {
    if (on && this.txLock.get()) throw new Error(this.txLock.get()!);
    this.mox.set({ ...this.mox.get(), [what]: on });
    const r = await this.post(`/api/tx/${what}`, { on });
    // Geweigerd of geen antwoord: de engine meldt dan niets, dus terug naar wat hij het laatst meldde.
    if (r === null) this.mox.set(this.engineMox);
    return r;
  }
  setDrive = (percent: number) => this.post("/api/tx/drive", { percent });
  /** Volume (AF) in dB, −50…+50 (met patch 04); de engine past het toe in de DSP vóór de geluidskaart. */
  setAfGain = (db: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, rxAfGainDb: db }); // optimistisch
    return this.post("/api/rx/afGain", { db });
  };
  /** Leveler-profiel: Auto (engine) of Custom (eigen doel, max. ophoging en tijden). */
  setRxLevelerConfig = (enabled: boolean, cfg: RxLevelerConfig) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, rxLevelerEnabled: enabled, rxLeveler: cfg });
    return this.post("/api/rx/leveler/config", { enabled, rxLeveler: cfg });
  };
  /** RX-leveler: tilt zacht geluid tot +24 dB op, met limiter tegen clippen. */
  setRxLeveler = (enabled: boolean) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, rxLevelerEnabled: enabled });
    return this.post("/api/rx/leveler", { enabled });
  };
  /**
   * MON zoals Thetis: alleen tijdens zenden de eigen zendaudio horen (de engine
   * demoduleert de zend-IQ); bij ontvangst gewoon de ontvanger. "Preview" (ook bij
   * RX de zendketen horen) blijft uit.
   */
  setMonitorOnTransmit = (on: boolean) =>
    this.put<{ monitorOnTransmit: boolean }>("/api/tx-audio-suite/preview", { enabled: false, monitorOnTransmit: on });
  /** Volume van de TX-monitor in dB. */
  setTxMonitorVolume = (volumeDb: number) => this.put("/api/tx-audio-suite/monitor-volume", { volumeDb });
  /** AGC-profiel (mode + Custom-parameters), vervangt het hele object. */
  setAgc = (agc: AgcConfig) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, agc });
    return this.post("/api/rx/agc", { agc });
  };
  /** AGC-T: maximale AGC-versterking (30…120 dB); in Fixed-mode de vaste versterking. */
  setAgcTop = (topDb: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, agcTopDb: topDb });
    return this.post("/api/agcGain", { topDb });
  };
  setAutoAgc = (enabled: boolean) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, autoAgcEnabled: enabled });
    return this.post("/api/auto-agc", { enabled });
  };
  /** Ruisonderdrukking/noise blanker: stuurt het hele NR-blok (engine vervangt het). */
  setNr = (patch: Partial<NrConfig>) => {
    const s = this.state.get();
    const nr: NrConfig = { ...DEFAULT_NR, ...(s?.nr ?? {}), ...patch };
    if (s) this.state.set({ ...s, nr });
    return this.post("/api/rx/nr", { nr });
  };
  private applyNotches(list: Notch[] | null) {
    if (!Array.isArray(list)) return;
    const j = JSON.stringify(list);
    if (j === this.notchesJson) return;
    this.notchesJson = j;
    this.notches.set(list);
  }
  /** Volledige notch-lijst naar de engine (de engine vervangt de lijst). */
  setNotches = async (list: Notch[]) => {
    const clean = list.map((n) => ({
      centerHz: Math.round(n.centerHz),
      widthHz: Math.round(Math.min(5000, Math.max(10, n.widthHz))),
      active: n.active,
      source: n.source ?? "BoltStation",
    }));
    this.applyNotches(clean); // optimistisch
    this.applyNotches(await this.post<Notch[]>("/api/rx/notches", { notches: clean }));
  };
  addNotch = (centerHz: number, widthHz = NOTCH_DEFAULT_WIDTH) =>
    this.setNotches([...this.notches.get(), { centerHz, widthHz, active: true }]);
  removeNotch = (i: number) => this.setNotches(this.notches.get().filter((_, k) => k !== i));
  updateNotch = (i: number, patch: Partial<Notch>) =>
    this.setNotches(this.notches.get().map((n, k) => (k === i ? { ...n, ...patch } : n)));
  /** Index van de notch onder `hz` (binnen de breedte of `marginHz`), anders −1. */
  notchAt = (hz: number, marginHz = 0) =>
    this.notches.get().findIndex((n) => Math.abs(n.centerHz - hz) <= n.widthHz / 2 + marginHz);
  /** Ruw binair bericht naar de engine (bv. 0xB2 Opus-microfoon). */
  sendBinary(b: Uint8Array): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(b);
    return true;
  }
  /** Zendaudio naar de engine: precies 960 samples (20 ms, 48 kHz, mono). Zelfde pad als een browser-microfoon. */
  sendMicPcm(block: Float32Array): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN || block.length !== 960) return false;
    const buf = new Uint8Array(1 + 960 * 4);
    buf[0] = 0x20;
    const dv = new DataView(buf.buffer);
    for (let i = 0; i < 960; i++) dv.setFloat32(1 + i * 4, block[i], true);
    ws.send(buf);
    return true;
  }

  // ── DEXP ────────────────────────────────────────────────────────────
  /** FIR-fase van het RX- of TX-filter (lineair of minimaal). */
  setFilterPhase = (dir: "rx" | "tx", phase: FilterPhase) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, [dir === "rx" ? "rxFilterPhase" : "txFilterPhase"]: phase });
    return this.post(`/api/${dir}/filter-phase`, { phase });
  };

  /** Steilheid (aantal taps) van het RX- of TX-filter: Soft 1024, Normal 2048, Sharp 4096, Taps8192. */
  setFilterWindow = (dir: "rx" | "tx", window: string) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, [dir === "rx" ? "rxFilterWindow" : "txFilterWindow"]: window });
    return this.post(`/api/${dir}/filter-window`, { window });
  };

  setDexp = (patch: Partial<DexpConfig>) => {
    const s = this.state.get();
    const config: DexpConfig = { ...DEFAULT_DEXP, ...(s?.dexp ?? {}), ...patch };
    if (s) this.state.set({ ...s, dexp: config });
    return this.post("/api/tx/dexp", { config });
  };
  getDexpMeter = () => this.get<{ peakDbv: number | null; gateOpen: boolean; active: boolean }>("/api/tx/dexp/meter");

  // ── PureSignal ──────────────────────────────────────────────────────
  private async postState(path: string, body: unknown) {
    const r = await this.post<EngineState>(path, body);
    if (r?.status) this.state.set(r);
    return r;
  }
  /** PureSignal aan/uit; auto = blijft bijregelen, anders één meting en die vasthouden. */
  setPs = async (enabled: boolean, auto = this.state.get()?.psAuto ?? true) => {
    if (!enabled) this.psMeters.set(null);
    return this.postState("/api/tx/ps", { enabled, auto, single: !auto });
  };
  setPsAdvanced = (p: { autoAttenuate?: boolean; moxDelaySec?: number; loopDelaySec?: number; ampDelayNs?: number; hwPeak?: number; memoryCorrection?: boolean }) =>
    this.postState("/api/tx/ps/advanced", p);
  setPsFeedbackAtten = (db: number) => this.postState("/api/tx/ps/feedback-attenuation", { db: Math.round(db) });
  psRunNow = () => this.post<{ started: boolean }>("/api/tx/ps/run-now");
  psReset = () => this.post("/api/tx/ps/reset");
  /**
   * Tweetoonsignaal (700/1913 Hz). LET OP: aan = zenden.
   * Bewust niet 1900: het verschil van 1200 Hz past precies in 48 kHz, zodat
   * er maar zo'n 20 vaste niveaus voorkomen. PureSignal wacht dan soms
   * eindeloos op een niveau dat nooit komt.
   */
  setTwoTone = (enabled: boolean) => {
    if (enabled && this.txLock.get()) return Promise.reject(new Error(this.txLock.get()!));
    return this.postState("/api/tx/twotone", enabled ? { enabled, freq1: 700, freq2: 1913 } : { enabled });
  };

  // ── Split ───────────────────────────────────────────────────────────
  /** Split aan/uit (niet tijdens zenden; de engine weigert dat). */
  setSplit = async (enabled: boolean, txHz?: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, splitEnabled: enabled, ...(txHz ? { splitTxHz: txHz } : {}) });
    if (enabled && txHz) await this.post("/api/tx/split/frequency", { receiver: 0, hz: Math.round(txHz) });
    await this.post("/api/tx/split", { receiver: 0, enabled });
    if (enabled && txHz) await this.post("/api/tx/split/frequency", { receiver: 0, hz: Math.round(txHz) });
  };
  setSplitTx = (hz: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, splitTxHz: Math.round(hz) });
    return this.post("/api/tx/split/frequency", { receiver: 0, hz: Math.round(hz) });
  };

  // ── Hardware ──────────────────────────────────────────────────────────
  /** Ontvangstverzwakking 0…31 dB. HL2: versterking = 19 − dB (dus +19…−12 dB). */
  setAtten = (db: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, attenDb: db });
    return this.post("/api/attenuator", { db: Math.round(db) });
  };
  setAutoAtt = (enabled: boolean) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, autoAttEnabled: enabled });
    return this.post("/api/auto-att", { enabled });
  };
  setDriveMax = (percent: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, driveMaxPct: percent });
    return this.post("/api/tx/drive-max", { percent: Math.round(percent) });
  };
  setTuneDrive = (percent: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, tunePct: percent });
    return this.post("/api/tx/tune-drive", { percent: Math.round(percent) });
  };
  getPaSettings = () => this.get<PaSettings>("/api/pa-settings");
  getPaDefaults = () => this.get<PaSettings>("/api/pa-settings/defaults");
  setPaSettings = (p: PaSettings) => this.put<PaSettings>("/api/pa-settings", p);
  getHl2Options = () => this.get<{ bandVolts: boolean }>("/api/radio/hl2-options");
  setHl2Options = (bandVolts: boolean) => this.put<{ bandVolts: boolean }>("/api/radio/hl2-options", { bandVolts });
  getHl2Gpio = () => this.get<{ supported: boolean; bits: number }>("/api/radio/hl2-gpio");
  setHl2Gpio = (bits: number) => this.put<{ supported: boolean; bits: number }>("/api/radio/hl2-gpio", { bits });
  getSupplyVolts = () => this.get<SupplyVolts>("/api/radio/supply-volts");
  getPaThermal = () => this.get<PaThermal>("/api/radio/pa-thermal");

  // ── Audio ─────────────────────────────────────────────────────────────
  audioDevices = () => this.get<AudioDevices>("/api/audio/devices");
  setAudioDevices = async (u: AudioDevicesUpdate) => {
    const r = await fetch(this.baseUrl + "/api/audio/devices", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...u, inputDeviceId: u.inputDeviceId ?? "", outputDeviceId: u.outputDeviceId ?? "" }),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(data?.error ?? `HTTP ${r.status}`);
    return data as AudioDevices;
  };
  /** Mic-versterking in dB (engine: −96…+70). */
  setMicGain = (db: number) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, micGainDb: db });
    return this.post("/api/mic-gain", { db: Math.round(db) });
  };
  /** RX-EQ (engine-patch 07): 3 banden + preamp, −12…+12 dB. */
  getRxEq = () => this.get<RxEq>("/api/rx/eq");
  setRxEq = (eq: RxEq) => this.post<RxEq>("/api/rx/eq", eq);
  /** TX-EQ: 10 banden + preamp, −24…+24 dB. */
  getTxEq = () => this.get<TxEq>("/api/tx/legacy-eq");
  setTxEq = (eq: TxEq) => this.post("/api/tx/legacy-eq", eq);
  setCfc = (config: CfcConfig) => {
    const s = this.state.get();
    if (s) this.state.set({ ...s, cfc: config });
    return this.post("/api/tx/cfc", { config });
  };
  getMute = () => this.get<{ muted: boolean }>("/api/audio/mute");
  setMute = (muted: boolean) => this.post<{ muted: boolean }>("/api/audio/mute", { muted });
}

export interface ShellEngineInfo {
  baseUrl: string;
  managed: boolean;
  running: boolean;
  binary: string | null;
  error: string | null;
  exitCode: number | null;
  portTakenByOther: boolean;
  consoleLog: string | null;
  consoleTail: string[];
  /** laatste keer dat de engine tijdens het werk vanzelf stopte (watchdog.rs) */
  crash: {
    at: number;
    exitCode: number | null;
    restarted: boolean;
    radio: string | null;
    radioLost: boolean;
    log: string | null;
  } | null;
}

export const isTauri = () => "__TAURI_INTERNALS__" in window;

/** Status van het engine-proces volgens de desktop-shell (null in een browser). */
export async function shellEngineInfo(restart = false): Promise<ShellEngineInfo | null> {
  if (!isTauri()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<ShellEngineInfo>(restart ? "engine_restart" : "engine_info");
}

/** Draait deze pagina uit de app zelf (en niet geserveerd door de engine)? */
export const isBundledPage = () =>
  isTauri() && (location.hostname === "tauri.localhost" || location.protocol === "tauri:");

/**
 * Wacht tot de engine klaar is. Serveert hij de interface zelf (--webroot), dan
 * geeft dit dat adres terug: zelfde origin als de API, dus geen CORS en geen
 * blokkade van de webview op verzoeken naar 127.0.0.1.
 */
export async function shellEngineReady(timeoutMs: number): Promise<{ ready: boolean; uiUrl: string | null; uiVersion: string }> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke("engine_ready", { timeoutMs });
}

/** Engine-adres: van de Tauri-shell, of (browser/dev) uit ?engine= of standaard. */
export async function resolveEngineUrl(): Promise<{ url: string; error?: string | null }> {
  const fromQuery = new URLSearchParams(location.search).get("engine");
  if (fromQuery) return { url: fromQuery };
  // Geserveerd door de engine zelf: zelfde origin is altijd goed.
  if (isTauri() && !isBundledPage() && location.protocol === "http:" && location.port !== "5173") {
    return { url: location.origin };
  }
  try {
    const info = await shellEngineInfo();
    if (info) return { url: info.baseUrl, error: info.error };
  } catch (e) {
    return { url: "http://127.0.0.1:4040", error: `desktop-shell niet bereikbaar: ${e}` };
  }
  // Geserveerd door de engine zelf via --webroot: zelfde origin.
  if (location.port && location.port !== "5173") return { url: location.origin };
  return { url: "http://127.0.0.1:4040" };
}

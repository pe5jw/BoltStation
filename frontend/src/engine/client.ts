// Verbinding met de lokale station-engine: REST (JSON) + WebSocket (binair).
// Uitsluitend 127.0.0.1 — er gaat niets naar buiten.

import { parseFrame, audioStreamRequest, type DisplayFrame, type RxMeters, type TxMeters } from "./wire";

export type RxMode =
  | "LSB" | "USB" | "CWL" | "CWU" | "AM" | "FM" | "SAM" | "DSB" | "DIGL" | "DIGU" | "FreeDv";

export const MODES: RxMode[] = ["LSB", "USB", "CWL", "CWU", "AM", "FM", "SAM", "DSB", "DIGL", "DIGU"];

/** Subset van StateDto (GET /api/state) die de frontend nu gebruikt. */
export interface EngineState {
  status: "Disconnected" | "Connecting" | "Connected" | "Error";
  endpoint: string | null;
  vfoHz: number;
  mode: RxMode;
  filterLowHz: number;
  filterHighHz: number;
  sampleRate: number;
  zoomLevel: number;
  attenDb: number;
  drivePct?: number;
  micGainDb?: number;
  rxAfGainDb?: number;
}

export interface DiscoveredRadio {
  ipAddress: string;
  boardId: string;
  firmwareVersion: string;
  busy: boolean;
  macAddress?: string;
}

type Listener = () => void;

/** Klein reactief store-object; React leest het via useSyncExternalStore. */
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
  readonly rxMeters = new Signal<RxMeters | null>(null);
  readonly txMeters = new Signal<TxMeters | null>(null);
  readonly mox = new Signal({ mox: false, tun: false });
  readonly lastError = new Signal<string | null>(null);

  private displayListeners = new Set<(f: DisplayFrame) => void>();
  private ws: WebSocket | null = null;
  private pollTimer: number | undefined;
  private reconnectTimer: number | undefined;
  private stopped = false;

  constructor(readonly baseUrl: string) {}

  get wsUrl() {
    // audio=0: geluid gaat via de native audio-uitgang van de engine, niet via de WebSocket.
    return this.baseUrl.replace(/^http/, "ws") + "/ws?audio=0";
  }

  start() {
    this.stopped = false;
    this.openSocket();
    this.pollState();
    this.pollTimer = window.setInterval(() => this.pollState(), 1000);
  }

  stop() {
    this.stopped = true;
    window.clearInterval(this.pollTimer);
    window.clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }

  onDisplay(cb: (f: DisplayFrame) => void) {
    this.displayListeners.add(cb);
    return () => this.displayListeners.delete(cb);
  }

  private openSocket() {
    this.link.set("connecting");
    const ws = new WebSocket(this.wsUrl);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      this.link.set("online");
      ws.send(audioStreamRequest(false));
    };
    ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer) || ev.data.byteLength === 0) return;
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
        case "mox":
          this.mox.set(fr.f);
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
      if (!this.stopped) this.reconnectTimer = window.setTimeout(() => this.openSocket(), 1500);
    };
    this.ws = ws;
  }

  private async pollState() {
    try {
      this.state.set(await this.get<EngineState>("/api/state"));
    } catch {
      /* engine (nog) niet bereikbaar — WebSocket-status laat dat al zien */
    }
  }

  // ── REST ──────────────────────────────────────────────────────────────
  async get<T>(path: string): Promise<T> {
    const r = await fetch(this.baseUrl + path);
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.json() as Promise<T>;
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
  connect = (ip: string, sampleRate = 192_000) =>
    this.post("/api/connect", { endpoint: `${ip}:1024`, sampleRate });
  disconnect = () => this.post("/api/disconnect");

  setVfo = (hz: number, receiver = 0) => {
    const s = this.state.get();
    if (s && receiver === 0) this.state.set({ ...s, vfoHz: hz }); // optimistisch
    return this.post("/api/vfo", { hz: Math.round(hz), receiver });
  };
  setMode = (mode: RxMode, receiver = 0) => this.post("/api/mode", { mode, receiver });
  setFilter = (low: number, high: number) => this.post("/api/bandwidth", { low, high });
  setZoom = (level: number, centerHz?: number) => this.post("/api/rx/zoom", { level, centerHz });
  setMox = (on: boolean) => this.post("/api/tx/mox", { on });
  setTun = (on: boolean) => this.post("/api/tx/tun", { on });
  setDrive = (percent: number) => this.post("/api/tx/drive", { percent });
}

/** Engine-adres: van de Tauri-shell, of (browser/dev) uit ?engine= of standaard. */
export async function resolveEngineUrl(): Promise<{ url: string; error?: string | null }> {
  const fromQuery = new URLSearchParams(location.search).get("engine");
  if (fromQuery) return { url: fromQuery };
  if ("__TAURI_INTERNALS__" in window) {
    const { invoke } = await import("@tauri-apps/api/core");
    const info = await invoke<{ baseUrl: string; error: string | null }>("engine_info");
    return { url: info.baseUrl, error: info.error };
  }
  // Geserveerd door de engine zelf via --webroot: zelfde origin.
  if (location.port && location.port !== "5173") return { url: location.origin };
  return { url: "http://127.0.0.1:4040" };
}

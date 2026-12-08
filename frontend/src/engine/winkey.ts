// Winkeyer-emulatie via TCP (Rust: winkey.rs). Hier: instellingen, status en
// in het hoofdvenster de RTTY-kant (tekst van de logger → RTTY-zender).

import type { EngineClient } from "./client";
import { loadRtty, sendRtty } from "./rtty";
import { stopTxAudio } from "./txaudio";

export interface WinkeyConfig {
  enabled: boolean;
  port: number;
  lan: boolean;
}
export interface WinkeyStatus {
  listening: boolean;
  address: string;
  client: string | null;
  hostOpen: boolean;
  wpm: number;
  sent: number;
  mode: string;
  error: string | null;
}

const inApp = () => "__TAURI_INTERNALS__" in window;
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}
export const winkeyGet = () => (inApp() ? invoke<WinkeyConfig>("winkey_get") : Promise.resolve({ enabled: false, port: 4545, lan: false }));
export const winkeySet = (config: WinkeyConfig) => (inApp() ? invoke<void>("winkey_set", { config }) : Promise.resolve());
export const winkeyStatus = () => (inApp() ? invoke<WinkeyStatus>("winkey_status") : Promise.resolve(null));

/** Alleen in het hoofdvenster: RTTY-tekst van de logger seinen, in volgorde. */
export async function startWinkeyRtty(engine: EngineClient) {
  if (!inApp()) return;
  const { listen } = await import("@tauri-apps/api/event");
  let queue = "";
  let busy = false;
  const pump = async () => {
    if (busy || !queue) return;
    busy = true;
    const text = queue;
    queue = "";
    try {
      await sendRtty(engine, text, loadRtty());
    } finally {
      busy = false;
      void pump();
    }
  };
  await listen<string>("winkey-rtty", (e) => {
    queue += e.payload;
    void pump();
  });
  await listen("winkey-rtty-stop", () => {
    queue = "";
    stopTxAudio();
  });
}

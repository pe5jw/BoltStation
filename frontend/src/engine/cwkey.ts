// MIDI-seinsleutel: de keyer draait in de app (Rust, cwkey.rs). Hier alleen de
// instellingen: eigen keuzes (iambic A/B, meeluistertoon op de pc) plus snelheid,
// gewicht en paddle-omwisseling uit de CW-instellingen van de engine en de
// TCI-poort. Het hoofdvenster houdt dit bij en stuurt het naar de keyer.

import type { EngineClient } from "./client";
import { getCwSettings } from "./cw";

export interface CwKeyLocal {
  iambic: "A" | "B";
  sidetone: boolean;
  sidetoneVolume: number;
}
const KEY = "boltstation.cwkey";
export const DEFAULT_CWKEY: CwKeyLocal = { iambic: "B", sidetone: true, sidetoneVolume: 40 };

export function loadCwKey(): CwKeyLocal {
  try {
    return { ...DEFAULT_CWKEY, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULT_CWKEY;
  }
}
export function saveCwKey(s: CwKeyLocal) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* niet erg */
  }
  window.dispatchEvent(new Event("boltstation-cwkey"));
}

export interface CwKeyStatus {
  connected: boolean;
  error: string | null;
  elements: number;
}

const inApp = () => "__TAURI_INTERNALS__" in window;
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}
export const cwKeyStatus = () => (inApp() ? invoke<CwKeyStatus>("cwkey_status") : Promise.resolve(null));

/** Alleen in het hoofdvenster: instellingen bijhouden en naar de keyer sturen. */
export function startCwKeySync(engine: EngineClient) {
  if (!inApp()) return;
  let last = "";
  const push = async () => {
    try {
      const [cw, tci] = await Promise.all([
        getCwSettings(engine),
        fetch(`${engine.baseUrl}/api/tci/status`).then((r) => r.json() as Promise<{ currentlyEnabled: boolean; currentPort: number }>),
      ]);
      const l = loadCwKey();
      const config = {
        wpm: cw.wpm,
        weight: cw.weight,
        paddleReverse: cw.paddleReverse,
        iambic: l.iambic,
        sidetone: l.sidetone,
        sidetoneHz: cw.sidetoneHz,
        sidetoneVolume: l.sidetoneVolume,
        tciPort: tci.currentlyEnabled ? tci.currentPort : 0,
      };
      const j = JSON.stringify(config);
      if (j !== last) {
        last = j;
        await invoke("cwkey_config", { config });
      }
    } catch {
      /* engine (nog) niet bereikbaar: volgende ronde opnieuw */
    }
  };
  void push();
  window.setInterval(push, 3000);
  window.addEventListener("storage", (e) => e.key === KEY && void push());
  window.addEventListener("boltstation-cwkey", () => void push());
}

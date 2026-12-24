// Zuinige stand: minder CPU voor oudere laptops en kleine computers.
//  - engine: spectrum/waterval maximaal 12 beelden per seconde (normaal 30), een
//    kleinere FFT voor het beeld (8192 i.p.v. 16384), breedband-spectrum uit;
//  - venster: spectrum en waterval tekenen op schermpixels i.p.v. device-pixels
//    (op een HiDPI-scherm 4× minder pixels);
//  - DeepRTTY: een venster per 2 s i.p.v. per 1 s (helft van het rekenwerk, tekst
//    ~1 s later).
// Opgeslagen in localStorage en via het storage-event meteen in alle vensters.
import { useSyncExternalStore } from "react";
import type { EngineClient } from "./client";

const KEY = "boltstation.lowPower";

export const LOW_POWER_FPS = 12;
export const NORMAL_FPS = 30;
const LOW_POWER_FFT = 8192;
const NORMAL_FFT = 16384;

let current = localStorage.getItem(KEY) === "1";
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      current = e.newValue === "1";
      changed();
    }
  });
}

export const lowPower = () => current;

/** Instellingen van de engine voor het beeld (live, zonder opnieuw verbinden). */
export function applyEngineDisplay(engine: EngineClient, on: boolean) {
  return engine
    .put("/api/display-settings", {
      displayMaxFrameRateHz: on ? LOW_POWER_FPS : NORMAL_FPS,
      rxDisplayFftSize: on ? LOW_POWER_FFT : NORMAL_FFT,
      ...(on ? { widebandDisplayEnabled: false } : {}),
    })
    .then(
      () => true,
      () => false,
    );
}

export function setLowPower(engine: EngineClient, on: boolean) {
  current = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* niet erg */
  }
  changed();
  return applyEngineDisplay(engine, on);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useLowPower = () => useSyncExternalStore(subscribe, lowPower);

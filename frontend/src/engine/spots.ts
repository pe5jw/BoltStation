// DX-spots die TCI-programma's (BoltCluster, een logger) naar de engine sturen (engine-patch 16).
// Gedeeld door het spectrum, de bandmap en Instellingen → Weergave.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { EngineClient, EngineState, RxMode, SpotInfo } from "./client";
import { rttyRfOffsets } from "./rtty";
import { pskTone, selectDigSub } from "./digmode";

const SPOTS_KEY = "boltstation.spots";

// ---- aan/uit: één instelling voor alle vensters (localStorage + storage-event) ----
const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(SPOTS_KEY) !== "0";
  } catch {
    return true;
  }
};
let current = read();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === SPOTS_KEY) {
      current = read();
      notify();
    }
  });
}
export const spotsEnabled = () => current;
export function setSpotsEnabled(on: boolean) {
  try {
    localStorage.setItem(SPOTS_KEY, on ? "1" : "0");
  } catch {
    /* niet erg */
  }
  current = on;
  notify();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** TCI-spots in het spectrum aan/uit (Weergave, knop "spots" in het spectrum). De bandmap toont ze altijd. */
export const useSpotsEnabled = () => useSyncExternalStore(subscribe, spotsEnabled);

/**
 * Spots van de engine bijhouden zolang `on`. `hasSpots`: de engine kent spots
 * (patch 16) en er is minstens één keer een lijst binnengekomen.
 */
export function useSpots(engine: EngineClient, on: boolean) {
  const [spots, setSpots] = useState<SpotInfo[]>([]);
  const [hasSpots, setHasSpots] = useState(false);
  useEffect(() => {
    if (!on) {
      setSpots([]);
      return;
    }
    let seq = -1;
    let alive = true;
    let missing = 0;
    const tick = async () => {
      try {
        const r = await engine.spotsGet(seq);
        missing = 0;
        if (!alive) return;
        if (r.changed) {
          seq = r.seq;
          setSpots(r.spots);
          setHasSpots(true);
        }
      } catch {
        // oude engine zonder spots: rustig aan
        missing++;
      }
    };
    void tick();
    const t = window.setInterval(() => {
      if (missing < 3 || missing % 15 === 0) void tick();
      else missing++;
    }, 2000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [engine, on]);
  return { spots, hasSpots };
}

/** Afstemmen op een spot, met de mode van de spot (als die bekend is). */
export async function tuneToSpot(engine: EngineClient, s: EngineState, sp: SpotInfo) {
  const m = sp.mode.toLowerCase();
  const hz = sp.freqHz;
  if (m === "cw") {
    if (s.mode !== "CWU" && s.mode !== "CWL") await engine.setMode(hz < 10_000_000 ? "CWL" : "CWU");
    await engine.setVfo(hz);
  } else if (m === "usb" || m === "lsb" || m === "am" || m === "fm") {
    const want = m.toUpperCase() as RxMode;
    if (s.mode !== want) await engine.setMode(want);
    await engine.setVfo(hz);
  } else if (m === "rtty") {
    await selectDigSub(engine, "DIGL", "rtty");
    const rt = rttyRfOffsets("DIGL");
    await engine.setVfo(Math.round(hz - (rt?.center ?? 0)));
  } else if (m === "ft8" || m === "ft4") {
    await selectDigSub(engine, "DIGU", m);
  } else if (m === "psk" || m === "digi") {
    await selectDigSub(engine, "DIGU", "psk");
    await engine.setVfo(Math.round(hz - pskTone.get()));
  } else {
    await engine.setVfo(hz);
  }
}

/** Klik op een spot: afstemmen en de TCI-programma's melden (clicked_on_spot). */
export function clickSpot(engine: EngineClient, sp: SpotInfo) {
  const s = engine.state.get();
  if (!s) return;
  void tuneToSpot(engine, s, sp).catch(() => {});
  void engine.spotClick(sp.call, sp.freqHz).catch(() => {});
}

/** Tekst voor de tooltip van een spot. */
export function spotTitle(sp: SpotInfo, minAgo: string) {
  return `${sp.call} · ${(sp.freqHz / 1000).toFixed(1)} kHz · ${sp.mode.toUpperCase()}${sp.spotter ? ` · de ${sp.spotter}` : ""}${sp.comment ? "\n" + sp.comment : ""}\n${minAgo}`;
}

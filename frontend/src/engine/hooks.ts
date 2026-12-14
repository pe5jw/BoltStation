import { createContext, useContext, useSyncExternalStore } from "react";
import type { EngineClient, Signal } from "./client";
import { startStationSync, station } from "./station";

import { T } from "../i18n";
export const EngineContext = createContext<EngineClient | null>(null);

export function useEngine(): EngineClient {
  const e = useContext(EngineContext);
  if (!e) throw new Error(T("EngineContext ontbreekt"));
  return e;
}

export function useSignal<T>(s: Signal<T>): T {
  return useSyncExternalStore(s.subscribe, s.get);
}

/** Stationsgegevens (roepnaam, locator, naam, QTH) uit Instellingen → Station. */
export function useStation() {
  const engine = useEngine();
  startStationSync(engine);
  return useSignal(station);
}

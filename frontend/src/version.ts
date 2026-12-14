// Versienummers, bij het bouwen ingevuld door vite.config.ts.
declare const __APP_VERSION__: string;
declare const __ENGINE_VERSION__: string;
declare const __ENGINE_COMMIT__: string;

export const APP_VERSION = __APP_VERSION__;
/** station-engine-versie uit engine.lock (met de BoltStation-patches) */
export const ENGINE_VERSION = __ENGINE_VERSION__;
export const ENGINE_COMMIT = __ENGINE_COMMIT__;

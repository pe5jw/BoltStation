import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

// Versie van de app (package.json) en de engine (engine.lock: "<commit>  # station-engine vX.Y.Z …")
const appVersion: string = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;
const lock = (() => {
  try {
    return readFileSync(new URL("../engine.lock", import.meta.url), "utf8");
  } catch {
    return "";
  }
})();
const engineVersion = /v\d+\.\d+\.\d+/.exec(lock)?.[0] ?? "";
const engineCommit = lock.trim().split(/\s+/)[0] ?? "";

// Relatieve paden, zodat dezelfde build werkt in Tauri én via de engine (--webroot).
export default defineConfig({
  plugins: [react()],
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __ENGINE_VERSION__: JSON.stringify(engineVersion),
    __ENGINE_COMMIT__: JSON.stringify(engineCommit),
  },
  clearScreen: false,
  // fs.allow "..": CREDITS.md staat in de hoofdmap van de repo (Instellingen → Over)
  server: { port: 5173, strictPort: true, host: "127.0.0.1", fs: { allow: [".."] } },
  // grens 1 MB: de interface laadt lokaal of via het LAN, niet over internet
  build: { target: "es2022", outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1000 },
});

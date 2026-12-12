import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relatieve paden, zodat dezelfde build werkt in Tauri én via de engine (--webroot).
export default defineConfig({
  plugins: [react()],
  base: "./",
  clearScreen: false,
  server: { port: 5173, strictPort: true, host: "127.0.0.1" },
  // grens 1 MB: de interface laadt lokaal of via het LAN, niet over internet
  build: { target: "es2022", outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1000 },
});

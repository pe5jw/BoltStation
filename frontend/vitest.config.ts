import { mergeConfig } from "vitest/config";
import base from "./vite.config";

// npm test: geen venster en geen engine nodig. Met VITE_ENGINE=http://127.0.0.1:4040 draait
// ook tests/engine.live.test.ts, tegen een echte engine zonder radio.
export default mergeConfig(base, {
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/browser.ts"],
    testTimeout: 30_000,
  },
});

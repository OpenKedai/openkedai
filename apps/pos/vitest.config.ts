import { defineConfig } from "vitest/config";

// Only the app's plain TypeScript logic (src/pos, and the build-time helpers beside
// app.config.js) runs in Vitest, on Node with better-sqlite3. Screens are checked with
// Maestro on devices.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "*.test.ts"],
    environment: "node",
    env: { TZ: "Asia/Kuala_Lumpur" },
  },
});

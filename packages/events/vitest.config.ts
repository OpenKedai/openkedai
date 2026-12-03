import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Malaysia time, so offset handling is tested with a non-UTC zone.
    env: { TZ: "Asia/Kuala_Lumpur" },
  },
});

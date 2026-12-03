import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Each workspace package with tests is its own Vitest project.
    projects: ["packages/*", "apps/server", "apps/web", "apps/pos", "scripts"],
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      // packages/core holds the money, tax and rounding rules: every branch is tested.
      include: ["packages/core/src/**/*.ts"],
      exclude: ["**/*.test.ts", "**/*.testkit.ts"],
      thresholds: { 100: true },
    },
  },
});

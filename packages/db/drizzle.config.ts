import { defineConfig } from "drizzle-kit";

// `pnpm --filter @openkedai/db db:generate` writes a new migration after a schema change.
// Never edit a migration that has been committed; add a new one instead.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema/index.ts",
  out: "./migrations",
});

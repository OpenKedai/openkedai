import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { journal, migrations } from "./migrations.generated";

describe("embedded migrations", () => {
  it("match the SQL files (run `pnpm --filter @openkedai/db db:embed` if this fails)", () => {
    const onDisk = JSON.parse(
      readFileSync(new URL("../migrations/meta/_journal.json", import.meta.url), "utf8"),
    );
    expect(journal).toEqual(onDisk);
    for (const entry of journal.entries) {
      const file = readFileSync(new URL(`../migrations/${entry.tag}.sql`, import.meta.url), "utf8");
      expect(migrations[`m${String(entry.idx).padStart(4, "0")}`]).toBe(file);
    }
  });
});

describe("runMigrations", () => {
  it("runs pending migrations as one script, once", async () => {
    const Database = (await import("better-sqlite3")).default;
    const { drizzle } = await import("drizzle-orm/better-sqlite3");
    const { runMigrations } = await import("./migrate");
    const sqlite = new Database(":memory:");
    const db = drizzle(sqlite);
    const scripts: string[] = [];
    const exec = (script: string) => {
      scripts.push(script);
      sqlite.exec(script);
    };

    await runMigrations(db, exec);
    expect(scripts).toHaveLength(2); // bookkeeping table, then every migration in one transaction
    expect(scripts[1]).toMatch(/^BEGIN;[\s\S]*COMMIT;$/);
    await runMigrations(db, exec);
    expect(scripts).toHaveLength(3); // only the bookkeeping check
    sqlite.close();
  });

  it("calls beforeMigrating only when an existing database is about to change", async () => {
    const Database = (await import("better-sqlite3")).default;
    const { drizzle } = await import("drizzle-orm/better-sqlite3");
    const { runMigrations } = await import("./migrate");
    const sqlite = new Database(":memory:");
    const exec = (script: string) => {
      sqlite.exec(script);
    };
    let calls = 0;
    const before = async () => {
      calls += 1;
    };
    // A brand new database: nothing to keep.
    const fresh = new Database(":memory:");
    await runMigrations(drizzle(fresh), (script) => void fresh.exec(script), before);
    expect(calls).toBe(0);
    fresh.close();
    // A database from before every migration: backed up first.
    sqlite.exec(
      `CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);
       INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES ('ancient', 1);`,
    );
    await runMigrations(drizzle(sqlite), exec, before);
    expect(calls).toBe(1);
    // Up to date: nothing runs.
    await runMigrations(drizzle(sqlite), exec, before);
    expect(calls).toBe(1);
    sqlite.close();
  });

  it("rolls back when a migration fails", async () => {
    const Database = (await import("better-sqlite3")).default;
    const { drizzle } = await import("drizzle-orm/better-sqlite3");
    const { runMigrations } = await import("./migrate");
    const sqlite = new Database(":memory:");
    const calls: string[] = [];
    const exec = (script: string) => {
      calls.push(script.slice(0, 8));
      if (script.startsWith("BEGIN")) throw new Error("disk full");
      if (script !== "ROLLBACK;") sqlite.exec(script);
    };
    await expect(runMigrations(drizzle(sqlite), exec)).rejects.toThrow("disk full");
    expect(calls.at(-1)).toBe("ROLLBACK");
    sqlite.close();
  });
});

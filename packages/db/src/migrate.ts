import { sql } from "drizzle-orm";
import type { SqliteDatabase } from "./event-store/drizzle";
import { journal, migrations } from "./migrations.generated";

/** Runs a script of SQL statements in one call: `sqlite.exec` (better-sqlite3) or `client.execAsync` (expo-sqlite). */
export type ExecScript = (script: string) => void | Promise<void>;

/** The newest migration this code knows, to refuse databases written by newer versions. */
export const LATEST_MIGRATION: number = Math.max(...journal.entries.map((entry) => entry.when));

/**
 * Brings a database's schema up to date with the embedded migrations. Pending
 * migrations run as one script in one transaction through `exec`, keeping the
 * same `__drizzle_migrations` bookkeeping as Drizzle's own migrator. One call
 * instead of one per statement matters on the web build, where every
 * synchronous expo-sqlite call can time out. Running it on every start is safe.
 * Refuses a database that a newer version of OpenKedai has migrated. `beforeMigrating` runs
 * first when an existing database is about to change (the server backs the file up there).
 */
export async function runMigrations(
  db: SqliteDatabase,
  exec: ExecScript,
  beforeMigrating?: () => Promise<void>,
): Promise<void> {
  await exec(
    `CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`,
  );
  const last = await db.get<{ latest: number | null }>(
    sql`SELECT MAX(created_at) AS latest FROM "__drizzle_migrations"`,
  );
  const applied = last.latest === null ? null : Number(last.latest);
  if (applied !== null && applied > LATEST_MIGRATION) {
    throw new Error(
      "This database was created by a newer version of OpenKedai. Update OpenKedai to open it.",
    );
  }

  const pending = journal.entries.filter((entry) => applied === null || entry.when > applied);
  if (pending.length === 0) return;
  if (applied !== null) await beforeMigrating?.();
  const statements = pending.flatMap((entry) => {
    const migration = migrations[`m${String(entry.idx).padStart(4, "0")}`];
    if (migration === undefined) throw new Error(`Missing migration ${entry.tag}`);
    const tag = entry.tag.replaceAll("'", "''");
    return [
      migration,
      `INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES ('${tag}', ${entry.when});`,
    ];
  });
  try {
    await exec(["BEGIN;", ...statements, "COMMIT;"].join("\n"));
  } catch (error) {
    await Promise.resolve(exec("ROLLBACK;")).catch(() => undefined);
    throw error;
  }
}

/**
 * The part of expo-sqlite's synchronous API that Drizzle's expo driver uses,
 * implemented on better-sqlite3. It lets the expo-sqlite adapter (and the same
 * Drizzle driver code the app runs) be tested in Node.
 */
import type Database from "better-sqlite3";
import type { SQLiteDatabase } from "expo-sqlite";

type Params = unknown[];

export function expoClientOn(sqlite: Database.Database): SQLiteDatabase {
  const client = {
    execSync(source: string) {
      sqlite.exec(source);
    },
    async execAsync(source: string) {
      sqlite.exec(source);
    },
    prepareSync(source: string) {
      const statement = sqlite.prepare(source);
      return {
        executeSync(params: Params = []) {
          if (statement.reader) {
            const rows = statement.all(...params);
            return {
              changes: 0,
              lastInsertRowId: 0,
              getAllSync: () => rows,
              getFirstSync: () => rows[0] ?? null,
            };
          }
          const result = statement.run(...params);
          return {
            changes: result.changes,
            lastInsertRowId: Number(result.lastInsertRowid),
            getAllSync: () => [],
            getFirstSync: () => null,
          };
        },
        executeForRawResultSync(params: Params = []) {
          const rows = statement.raw(true).all(...params);
          return { getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
        },
        finalizeSync() {},
      };
    },
  };
  return client as unknown as SQLiteDatabase;
}

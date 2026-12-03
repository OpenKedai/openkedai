import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { SqliteDatabase } from "../event-store/drizzle";

/**
 * Writing a large catalog change in small steps (catalog sync, ADR 0038).
 *
 * On a device every statement is a synchronous call. In the POS's web build (expo-sqlite on
 * wa-sqlite in a worker) the page spins while it waits and gives up with "Sync operation
 * timeout" after a fixed number of spins: about 45 ms on a laptop. A statement outside a
 * transaction also commits, and a commit there costs 10-40 ms of storage flushes whatever its
 * size, so a catalog change of hundreds of items (dozens of INSERTs of 900 values, each its own
 * commit) failed part-way, and again on every retry. On native builds the same calls hold the JS
 * thread, so a cheap tablet applying 2,000 items froze the till until it was done.
 *
 * So writes go in steps: a step is one transaction of statements binding about
 * `VALUES_PER_STEP` values together (one commit instead of one per statement), run
 * synchronously so nothing else can write between its BEGIN and COMMIT, and the work yields to
 * the event loop between steps, so the screen, the scanner and the sync engine's timers run.
 */

/** Values bound in one multi-row INSERT. Under SQLite's lowest variable limit (999). */
export const VALUES_PER_STATEMENT = 250;

/** Values bound by the statements of one step (one transaction). */
export const VALUES_PER_STEP = 2_000;

/** One statement to run: `values` is how many values it binds. */
export type Write = {
  values: number;
  query: (db: SqliteDatabase) => { run(): unknown };
};

/**
 * Resolves on a later turn of the event loop, after pending timers, input and messages:
 * `setImmediate` in Node and React Native, a `MessageChannel` message in browsers (which don't
 * clamp it the way they clamp nested `setTimeout(0)` to 4 ms), `setTimeout` otherwise.
 */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof setImmediate === "function") {
      setImmediate(resolve);
    } else if (typeof MessageChannel === "function") {
      const channel = new MessageChannel();
      // A browser's port (Node's types describe Node's own).
      const port = channel.port1 as unknown as { onmessage: () => void; close(): void };
      port.onmessage = () => {
        port.close();
        resolve();
      };
      channel.port2.postMessage(null);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/** Rows per multi-row INSERT for rows of `columns` values each. */
export function rowsPerStatement(columns: number): number {
  return Math.max(1, Math.floor(VALUES_PER_STATEMENT / columns));
}

/**
 * Writes that must commit together, never split between steps: a product and its option links,
 * which carry no version of their own, so a retry that finds the product already stored would
 * never write them again.
 */
export type WriteGroup = readonly Write[];

const valuesOf = (item: Write | WriteGroup): number =>
  "query" in item ? item.values : item.reduce((total, write) => total + write.values, 0);

/**
 * Groups writes into steps of at most `VALUES_PER_STEP` values (a bigger write or group alone);
 * a group's writes always share a step.
 */
export function stepsOf(writes: readonly (Write | WriteGroup)[]): Write[][] {
  const steps: Write[][] = [];
  let step: Write[] = [];
  let values = 0;
  for (const item of writes) {
    const size = valuesOf(item);
    if (step.length > 0 && values + size > VALUES_PER_STEP) {
      steps.push(step);
      step = [];
      values = 0;
    }
    if ("query" in item) step.push(item);
    else step.push(...item);
    values += size;
  }
  if (step.length > 0) steps.push(step);
  return steps;
}

/**
 * Runs the writes in order, a step at a time. With a synchronous driver (better-sqlite3 on the
 * hub, expo-sqlite on devices) each step is one transaction; a step that fails is rolled back
 * and the error thrown, with the steps before it kept (catalog rows are versioned, so applying
 * the same rows again finishes the job). An asynchronous driver runs them one by one.
 */
export async function writeInSteps(
  db: SqliteDatabase,
  writes: readonly (Write | WriteGroup)[],
): Promise<void> {
  const synchronous = (db as unknown as { resultKind?: string }).resultKind === "sync";
  const steps = stepsOf(writes);
  for (const [index, step] of steps.entries()) {
    if (index > 0) await nextTurn();
    if (synchronous) {
      (db as BaseSQLiteDatabase<"sync", unknown>).transaction((tx) => {
        for (const write of step) write.query(tx as unknown as SqliteDatabase).run();
      });
    } else {
      for (const write of step) await write.query(db).run();
    }
  }
}

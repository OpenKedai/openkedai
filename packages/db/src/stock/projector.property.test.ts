/**
 * The property ADR 0040 rests on: whatever order events arrive in, however they are cut into
 * batches, and wherever a run is cut short, the stock tables end up as one pass over the final
 * log gives them, and as core gives them from every order replayed whole.
 */
import { describe, expect, it } from "vitest";
import { openDatabase } from "../sqlite/better-sqlite3";
import { arrivals, random, randomLog } from "./log.testkit";
import { createStockProjector } from "./projector";
import { failingAfter, Killed, readTables, referenceTables } from "./projector.testkit";

const SEEDS = Number(process.env.OPENKEDAI_STOCK_SEEDS ?? 300);

describe("the stock projection converges (ADR 0040)", () => {
  it(`gives the same tables for any arrival order, batching and interruption (${SEEDS} seeds)`, async () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rand = random(seed * 7919);
      const log = randomLog(seed);
      const device = await openDatabase(":memory:");
      try {
        for (const chunk of arrivals(log, rand)) {
          // Some copies arrive twice (a resend after a lost answer).
          await device.events.append(rand() < 0.1 ? [...chunk, ...chunk] : chunk);
          if (rand() < 0.5) continue;
          const batch = 1 + Math.floor(rand() * 50);
          // A third of the runs are killed somewhere, then run again by a fresh projector.
          const writes = rand() < 0.33 ? Math.floor(rand() * 12) : Number.POSITIVE_INFINITY;
          await createStockProjector(failingAfter(device.db, writes), device.events, { batch })
            .catchUp()
            .catch((error: unknown) => {
              if (!(error instanceof Killed)) throw error;
            });
        }
        await createStockProjector(device.db, device.events, {
          batch: 1 + Math.floor(rand() * 50),
        }).catchUp();
        const incremental = await readTables(device.db);

        const hub = await openDatabase(":memory:");
        try {
          await hub.events.append(log.all);
          await createStockProjector(hub.db, hub.events).catchUp();
          const onePass = await readTables(hub.db);
          expect(incremental, `seed ${seed}`).toEqual(onePass);
          expect(onePass, `seed ${seed}`).toEqual(referenceTables(log.all));
        } finally {
          hub.close();
        }
      } finally {
        device.close();
      }
    }
  }, 600_000);
});

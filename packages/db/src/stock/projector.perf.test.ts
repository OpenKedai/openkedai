/**
 * The plan's targets for a large hub (ADR 0040): 100,000 orders × 3 lines caught up in one first
 * pass under 120 s, then a sale's catch-up under 50 ms. Slow, so skipped unless OPENKEDAI_PERF=1:
 *
 *   OPENKEDAI_PERF=1 npx vitest run packages/db/src/stock/projector.perf.test.ts
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../sqlite/better-sqlite3";
import { appendSales, measureStockProjection } from "./bulk";
import { readTables, referenceTables } from "./projector.testkit";

const ORDERS = Number(process.env.OPENKEDAI_PERF_ORDERS ?? 100_000);

describe.skipIf(!process.env.OPENKEDAI_PERF)("stock projection at scale", () => {
  it(`catches up ${ORDERS} orders × 3 lines incrementally`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "openkedai-stock-perf-"));
    const open = await openDatabase(join(dir, "shop.sqlite"));
    try {
      const appendStart = performance.now();
      const events = await appendSales(open.events, { orders: ORDERS });
      const appendMs = performance.now() - appendStart;
      const measure = await measureStockProjection(open.db, open.events, events);
      console.log(
        `stock perf: ${ORDERS} orders, ${events} events (appended in ${(appendMs / 1000).toFixed(1)} s); ` +
          `first pass ${(measure.firstPassMs / 1000).toFixed(1)} s, peak RSS ${measure.firstPassPeakMb.toFixed(0)} MB; ` +
          `a sale ${measure.saleMs.toFixed(1)} ms; a start with nothing new ${measure.startMs.toFixed(1)} ms`,
      );
      expect(measure.firstPassMs).toBeLessThan(120_000);
      expect(measure.saleMs).toBeLessThan(50);
      expect(measure.startMs).toBeLessThan(20);
      if (ORDERS <= 5000) {
        const all = (await open.events.since(0, 10_000_000)).events;
        expect(await readTables(open.db)).toEqual(referenceTables(all));
      }
    } finally {
      open.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 600_000);
});

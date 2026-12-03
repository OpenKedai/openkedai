/**
 * The stock measures of `pnpm budget` (ADR 0040), in this process on better-sqlite3 in a
 * temporary file, as a hub or a device keeps its stock projection:
 *
 *   first pass        under 20 s for 20,000 orders × 3 lines (the update to M16 reads the
 *                     whole log once)
 *   a sale            under 50 ms to catch up after one more sale is recorded
 *   a start           under 20 ms to start with nothing new (one setting, one page of events)
 *
 * The hub's busy-memory target is measured as before, with its projector running.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import {
  appendSales,
  measureStockProjection,
  type StockMeasure,
} from "@openkedai/db/stock-testing";

export const STOCK_BUDGET_ORDERS = 20_000;

export async function measureStock(orders = STOCK_BUDGET_ORDERS): Promise<StockMeasure> {
  const dir = mkdtempSync(join(tmpdir(), "openkedai-stock-budget-"));
  const open = await openDatabase(join(dir, "shop.sqlite"));
  try {
    const events = await appendSales(open.events, { orders });
    return await measureStockProjection(open.db, open.events, events);
  } finally {
    open.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

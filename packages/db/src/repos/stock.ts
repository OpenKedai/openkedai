/**
 * Reading the stock projection (ADR 0040), and a device's stock take in progress. Catch the
 * projector up first (`createStockProjector(…).catchUp()`) to include the latest events.
 */
import type { StockRow } from "@openkedai/core";
import { and, asc, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { stockLevels as levels, stockHistory, stockTakeLines } from "../schema";
import { chunks, fromHistoryRow } from "../stock/rows";
import type { Scope } from "./scope";

/** On hand per product id in the scope's outlet; a product without a row has 0 and is left out. */
export async function stockLevels(
  db: SqliteDatabase,
  scope: Scope,
  productIds?: readonly string[],
): Promise<Map<string, number>> {
  const where = (ids?: string[]) =>
    and(
      eq(levels.tenantId, scope.tenantId),
      eq(levels.outletId, scope.outletId),
      ids ? inArray(levels.productId, ids) : undefined,
    );
  const select = (ids?: string[]) =>
    db
      .select({ productId: levels.productId, onHand: levels.onHand })
      .from(levels)
      .where(where(ids));
  const rows = productIds
    ? (await Promise.all(chunks([...new Set(productIds)], 500).map(select))).flat()
    : await select();
  return new Map(rows.map((row) => [row.productId, row.onHand]));
}

/** Every outlet's levels in this database, for plugins (ADR 0040): rows with stock only. */
export async function allStockLevels(
  db: SqliteDatabase,
  tenantId: string,
  productIds?: readonly string[],
): Promise<{ outletId: string; productId: string; onHand: number }[]> {
  const select = (ids?: string[]) =>
    db
      .select({
        outletId: levels.outletId,
        productId: levels.productId,
        onHand: levels.onHand,
      })
      .from(levels)
      .where(and(eq(levels.tenantId, tenantId), ids ? inArray(levels.productId, ids) : undefined))
      .orderBy(asc(levels.outletId), asc(levels.productId));
  const rows = productIds
    ? (await Promise.all(chunks([...new Set(productIds)], 500).map(select))).flat()
    : await select();
  return rows.filter((row) => row.onHand !== 0);
}

/** The cursor of a history page: the last row's `occurredAt`, a NUL, and its id. */
export function historyCursor(row: Pick<StockRow, "occurredAt" | "id">): string {
  return `${row.occurredAt}\0${row.id}`;
}

/** A product's movements, newest first, a page at a time (`before`: `historyCursor`). */
export async function stockHistoryOf(
  db: SqliteDatabase,
  scope: Scope,
  productId: string,
  page: { before?: string; limit?: number } = {},
): Promise<{ rows: StockRow[]; more: boolean }> {
  const limit = Math.max(1, Math.min(page.limit ?? 50, 500));
  const [at, id] = page.before?.split("\0") ?? [];
  const rows = await db
    .select()
    .from(stockHistory)
    .where(
      and(
        eq(stockHistory.tenantId, scope.tenantId),
        eq(stockHistory.outletId, scope.outletId),
        eq(stockHistory.productId, productId),
        at !== undefined && id !== undefined
          ? or(
              lt(stockHistory.occurredAt, at),
              and(eq(stockHistory.occurredAt, at), lt(stockHistory.id, id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(stockHistory.occurredAt), desc(stockHistory.id))
    .limit(limit + 1);
  return { rows: rows.slice(0, limit).map(fromHistoryRow), more: rows.length > limit };
}

/**
 * Movements in the outlet from local date `from` to `to` (YYYY-MM-DD, inclusive, compared with
 * the date each row's time carries), oldest first.
 */
export async function stockHistoryBetween(
  db: SqliteDatabase,
  scope: Scope,
  from: string,
  to: string,
): Promise<StockRow[]> {
  const end = new Date(`${to}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const rows = await db
    .select()
    .from(stockHistory)
    .where(
      and(
        eq(stockHistory.tenantId, scope.tenantId),
        eq(stockHistory.outletId, scope.outletId),
        gte(stockHistory.occurredAt, from),
        lt(stockHistory.occurredAt, end.toISOString().slice(0, 10)),
      ),
    )
    .orderBy(asc(stockHistory.occurredAt), asc(stockHistory.id));
  return rows.map(fromHistoryRow);
}

export type StockTakeLineRow = typeof stockTakeLines.$inferSelect;

/** Sets a product's count in a stock take (again replaces it). */
export async function saveTakeLine(
  db: SqliteDatabase,
  scope: Scope,
  line: {
    takeId: string;
    productId: string;
    counted: number;
    expected: number;
    countedAt: string;
    staffId: string;
  },
): Promise<void> {
  const row = { ...line, tenantId: scope.tenantId, outletId: scope.outletId };
  await db
    .insert(stockTakeLines)
    .values(row)
    .onConflictDoUpdate({
      target: [stockTakeLines.takeId, stockTakeLines.productId],
      set: {
        counted: row.counted,
        expected: row.expected,
        countedAt: row.countedAt,
        staffId: row.staffId,
      },
    });
}

/** A stock take's lines, in the order they were counted. */
export async function takeLines(db: SqliteDatabase, takeId: string): Promise<StockTakeLineRow[]> {
  return db
    .select()
    .from(stockTakeLines)
    .where(eq(stockTakeLines.takeId, takeId))
    .orderBy(asc(stockTakeLines.countedAt), asc(stockTakeLines.productId));
}

export async function removeTakeLine(
  db: SqliteDatabase,
  takeId: string,
  productId: string,
): Promise<void> {
  await db
    .delete(stockTakeLines)
    .where(and(eq(stockTakeLines.takeId, takeId), eq(stockTakeLines.productId, productId)));
}

export async function clearTake(db: SqliteDatabase, takeId: string): Promise<void> {
  await db.delete(stockTakeLines).where(eq(stockTakeLines.takeId, takeId));
}

/**
 * Cost prices (ADR 0040). Hub only: these tables are not catalog tables, so no device ever
 * receives them, and costs are never put in events or given to plugins.
 */
import { type Money, sen } from "@openkedai/core";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { productCostChanges, productCosts } from "../schema";
import { chunks } from "../stock/rows";
import { newId, type Scope } from "./scope";

export type CostSource = "form" | "import" | "receipt";
export type CostChange = {
  id: string;
  productId: string;
  cost: Money;
  source: CostSource;
  eventId: string | null;
  staffId: string;
  at: string;
};

/** Current cost per product id (sen per piece, or per kg, l or m); products without one left out. */
export async function costsOf(
  db: SqliteDatabase,
  scope: Scope,
  productIds?: readonly string[],
): Promise<Map<string, Money>> {
  const select = (ids?: string[]) =>
    db
      .select({ productId: productCosts.productId, cost: productCosts.cost })
      .from(productCosts)
      .where(
        and(
          eq(productCosts.tenantId, scope.tenantId),
          eq(productCosts.outletId, scope.outletId),
          ids ? inArray(productCosts.productId, ids) : undefined,
        ),
      );
  const rows = productIds
    ? (await Promise.all(chunks([...new Set(productIds)], 500).map(select))).flat()
    : await select();
  return new Map(rows.map((row) => [row.productId, sen(row.cost)]));
}

/**
 * Sets a product's current cost and records the change; `null` removes the current cost and
 * records nothing. The same cost again changes nothing.
 */
export async function setCost(
  db: SqliteDatabase,
  scope: Scope,
  change: {
    productId: string;
    cost: Money | null;
    source: CostSource;
    eventId?: string;
    staffId: string;
    at: string;
  },
): Promise<void> {
  if (change.cost === null) {
    await db.delete(productCosts).where(eq(productCosts.productId, change.productId));
    return;
  }
  if (!Number.isSafeInteger(change.cost) || change.cost < 0) {
    throw new RangeError("A cost is a whole, non-negative number of sen");
  }
  const [current] = await db
    .select({ cost: productCosts.cost })
    .from(productCosts)
    .where(eq(productCosts.productId, change.productId))
    .limit(1);
  if (current?.cost === change.cost) return;
  const values = {
    ...scope,
    cost: change.cost,
    updatedAt: change.at,
    updatedBy: change.staffId,
  };
  await db
    .insert(productCosts)
    .values({ productId: change.productId, ...values })
    .onConflictDoUpdate({ target: productCosts.productId, set: values });
  await db.insert(productCostChanges).values({
    id: newId(),
    ...scope,
    productId: change.productId,
    cost: change.cost,
    source: change.source,
    eventId: change.eventId ?? null,
    staffId: change.staffId,
    at: change.at,
  });
}

/** A product's cost changes, newest first. */
export async function costHistory(db: SqliteDatabase, productId: string): Promise<CostChange[]> {
  const rows = await db
    .select()
    .from(productCostChanges)
    .where(eq(productCostChanges.productId, productId))
    .orderBy(desc(productCostChanges.at), desc(productCostChanges.id));
  return rows.map((row) => ({
    id: row.id,
    productId: row.productId,
    cost: sen(row.cost),
    source: row.source,
    eventId: row.eventId,
    staffId: row.staffId,
    at: row.at,
  }));
}

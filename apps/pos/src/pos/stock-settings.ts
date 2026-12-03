import { updateOutlet } from "@openkedai/db";
import type { PosContext } from "./context";
import type { StaffRole } from "./price-entry";

/**
 * The outlet's stock settings (ADR 0040): the out-of-stock notice and who may receive, adjust
 * and count. They reach the hub and the other tills with the catalog.
 */
export const STOCK_ROLES: readonly StaffRole[] = ["cashier", "manager", "owner"];

export async function setWarnOutOfStock(ctx: PosContext, on: boolean): Promise<void> {
  await updateOutlet(ctx.db, ctx.outletId, { warnOutOfStock: on });
}

/**
 * Only an owner may change who manages stock, as in the back office: otherwise a manager could
 * undo "Owners only".
 */
export async function setStockRole(
  ctx: PosContext,
  by: { role: StaffRole },
  role: StaffRole,
): Promise<void> {
  if (by.role !== "owner") throw new Error("Only an owner can change who manages stock");
  await updateOutlet(ctx.db, ctx.outletId, { stockRole: role });
}

import type { PosExtras, Tender } from "@openkedai/core";
import { loadTenders } from "@openkedai/db";
import { type PosContext, scopeOf } from "../context";

/** The owner's payment types (M12), as the checkout offers them: `shop:<id>`. */
export async function shopTenders(ctx: PosContext): Promise<Tender[]> {
  return (await loadTenders(ctx.db, scopeOf(ctx))).map((row) => ({
    id: `shop:${row.id}`,
    name: row.name,
    method: row.method,
    reference: row.reference,
    last4: row.last4,
  }));
}

/** The hub plugins' items with the owner's payment types first. */
export function withShopTenders(extras: PosExtras, own: readonly Tender[]): PosExtras {
  return own.length === 0 ? extras : { ...extras, tenders: [...own, ...extras.tenders] };
}

import { type Order, stockQuantityOf } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { currentOutlet, type PosContext } from "./context";
import { onHandOf } from "./stock";

/**
 * The out-of-stock notice (ADR 0040): a warning, never a block. Selling goes on whatever the
 * count says, and stock may go below zero.
 */

/**
 * The product of the line an add put on the order: a new line, or one whose quantity grew (a
 * scan of the same item again). Null when nothing was added.
 */
export function addedProductId(before: Order | null, after: Order): string | null {
  const old = new Map((before?.id === after.id ? before.lines : []).map((l) => [l.lineId, l]));
  for (let at = after.lines.length - 1; at >= 0; at--) {
    const line = after.lines[at];
    if (!line || line.voided || line.moved) continue;
    const was = old.get(line.lineId);
    if (!was || line.quantity > was.quantity) return line.productId;
  }
  return null;
}

/**
 * The notice when the outlet's `warnOutOfStock` is on and a tracked product is added beyond
 * what's on hand: this order's lines of it (not yet sold, so not in the projection) take more
 * than the level. So the last one on the shelf sells quietly, and the next one warns. `shown`:
 * whether this till shows stock at all (`stockShown`).
 */
export async function stockWarningFor(
  ctx: PosContext,
  order: Order,
  product: Product,
  shown: boolean,
): Promise<{ onHand: number } | null> {
  if (!shown || !product.trackStock) return null;
  const outlet = await currentOutlet(ctx);
  if (!outlet.warnOutOfStock) return null;
  const onHand = (await onHandOf(ctx, [product.id])).get(product.id) ?? 0;
  const inOrder = order.lines
    .filter((line) => line.productId === product.id && !line.voided && !line.moved)
    .reduce((sum, line) => sum + stockQuantityOf(line), 0);
  return onHand - inOrder < 0 ? { onHand } : null;
}

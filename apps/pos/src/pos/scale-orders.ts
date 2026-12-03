import {
  estimateQuantity,
  type Order,
  type ScaleLabel,
  type ScaleLabelRef,
  sen,
} from "@openkedai/core";
import { newId, type Product } from "@openkedai/db";
import { assertCanSell } from "./attendance";
import { currentOutlet, type PosContext } from "./context";
import { openOrder, record, taxSnapshotFor } from "./orders";
import type { Opening } from "./retail-orders";

/**
 * Lines read from scale labels (ADR 0039).
 *
 * - A **weight label** adds a line sold by weight: the product's price per unit × the label's
 *   weight, rounded once by core.
 * - A **price label** adds one at the label's price: the label is what the customer saw. For an
 *   item sold by weight, the line keeps an estimate of the weight (for stock, M16).
 *
 * Neither is a price keyed in at the till, so the outlet's role rule for prices doesn't apply.
 * The scale knows nothing of options, so a label's line has none; each label is its own line.
 */
export async function addScaleLabel(
  ctx: PosContext,
  staffId: string,
  order: Order | null,
  product: Product,
  label: ScaleLabel,
  opening: Opening,
): Promise<{ order: Order; opened: boolean }> {
  if (label.embedded === "weight" && !product.unit) {
    throw new RangeError(`${product.name} is sold by the piece; a weight label can't add it`);
  }
  await assertCanSell(ctx, staffId);
  const outlet = await currentOutlet(ctx);
  const target = order ?? (await openOrder(ctx, staffId, opening));
  const price = sen(product.price);
  const line =
    label.embedded === "weight"
      ? { unitPrice: price, quantity: label.quantity, ...(product.unit && { unit: product.unit }) }
      : { unitPrice: label.price, quantity: 1 };
  const estimate =
    label.embedded === "price" && product.unit ? estimateQuantity(label.price, price) : undefined;
  const scaleLabel: ScaleLabelRef = {
    code: label.code,
    embedded: label.embedded,
    ...(estimate !== undefined && { estimatedQuantity: estimate }),
  };
  const next = await record(ctx, staffId, target.id, "order.item_added", {
    lineId: newId(),
    productId: product.id,
    name: product.name,
    ...line,
    modifiers: [],
    tax: taxSnapshotFor(ctx, outlet, product),
    serviceCharge: product.serviceCharge,
    scaleLabel,
  });
  return { order: next, opened: order === null };
}

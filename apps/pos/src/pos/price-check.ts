import { type BasisPoints, type Money, sen, shelfPrice } from "@openkedai/core";
import { type Product, schema } from "@openkedai/db";
import { currentOutlet, type PosContext } from "./context";
import { pricingFor, taxSnapshotFor } from "./orders";
import type { Opening } from "./retail-orders";
import { onHandOf } from "./stock";

/** What the price check card shows for an item (the plan of 2026-12-02). */
export type PriceCheck = {
  product: Product;
  /** Core's `shelfPrice`: the price of one as a shelf label prints it. */
  shelf: { price: Money; tax: Money; includesTax: boolean };
  taxCode: string;
  rateBasisPoints: BasisPoints;
  /** The category's name. */
  category: string | null;
  /** On hand (thousandths) for an item that tracks stock, when the till shows stock (ADR 0040). */
  stock?: { onHand: number };
};

/**
 * In the pricing of the channel the register opens on (`opening.channel`), with the tax code the
 * item would be sold under (an unregistered shop's code included). Reads only: no order, no event.
 */
export async function priceCheck(
  ctx: PosContext,
  product: Product,
  opening: Opening,
  options: { stock?: boolean } = {},
): Promise<PriceCheck> {
  const outlet = await currentOutlet(ctx);
  const tax = taxSnapshotFor(ctx, outlet, product);
  const shelf = shelfPrice({
    price: sen(product.price),
    rateBasisPoints: tax.rateBasisPoints,
    pricing: pricingFor(outlet, opening.channel),
  });
  // A shop has few categories: read their names rather than add a query to the db package.
  const categories = product.categoryId
    ? await ctx.db
        .select({ id: schema.categories.id, name: schema.categories.name })
        .from(schema.categories)
    : [];
  const category = categories.find((entry) => entry.id === product.categoryId);
  const onHand =
    options.stock && product.trackStock
      ? ((await onHandOf(ctx, [product.id])).get(product.id) ?? 0)
      : null;
  return {
    product,
    shelf,
    taxCode: tax.code,
    rateBasisPoints: tax.rateBasisPoints,
    category: category?.name ?? null,
    ...(onHand !== null && { stock: { onHand } }),
  };
}

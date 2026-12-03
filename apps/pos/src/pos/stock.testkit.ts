import { sen } from "@openkedai/core";
import { type Product, saveProduct } from "@openkedai/db";
import { scopeOf } from "./context";
import { addItem, openOrderWithItem, pay } from "./orders";
import { RETAIL_OPENING } from "./retail-orders";
import type { Shop } from "./till.testkit";

/** Test support for stock (ADR 0040): tracking products and selling them on a test till. */

/** Saves `product` again with the fields given (the rest kept as they are). */
export async function changeProduct(
  shop: Shop,
  product: Product,
  change: {
    trackStock?: boolean;
    lowStock?: number | null;
    parentId?: string | null;
    variantLabel?: string | null;
    name?: string;
    barcodes?: string[];
    sku?: string | null;
  },
): Promise<Product> {
  await saveProduct(shop.ctx.db, scopeOf(shop.ctx), {
    id: product.id,
    categoryId: product.categoryId,
    name: change.name ?? product.name,
    price: product.price,
    taxCode: product.taxCode,
    serviceCharge: product.serviceCharge,
    sendToKitchen: product.sendToKitchen,
    sortOrder: product.sortOrder,
    ...change,
  });
  const found = (await shop.catalog()).products.find((p) => p.id === product.id);
  if (!found) throw new Error("product gone");
  return found;
}

export const track = (shop: Shop, name: string, lowStock: number | null = null) =>
  shop
    .product(name)
    .then((product) => changeProduct(shop, product, { trackStock: true, lowStock }));

/** A new product saved as a variant of `parent`. */
export async function addVariant(
  shop: Shop,
  parent: Product,
  label: string,
  extra: { barcodes?: string[]; trackStock?: boolean; sortOrder?: number } = {},
): Promise<Product> {
  const id = await saveProduct(shop.ctx.db, scopeOf(shop.ctx), {
    categoryId: parent.categoryId,
    name: `${parent.name} ${label}`,
    price: parent.price,
    taxCode: parent.taxCode,
    serviceCharge: false,
    sendToKitchen: false,
    parentId: parent.id,
    variantLabel: label,
    ...extra,
  });
  const found = (await shop.catalog()).products.find((p) => p.id === id);
  if (!found) throw new Error("variant not saved");
  return found;
}

/** Sells `lines` in one cash sale on the shop's register and closes it. */
export async function sell(
  shop: Shop,
  lines: readonly { product: Product; quantity: number }[],
): Promise<string> {
  const [first, ...rest] = lines;
  if (!first) throw new Error("nothing to sell");
  let order = await openOrderWithItem(shop.ctx, shop.owner.id, RETAIL_OPENING, {
    product: first.product,
    modifiers: [],
    quantity: first.quantity,
  });
  for (const line of rest) {
    order = await addItem(shop.ctx, shop.owner.id, order.id, {
      product: line.product,
      modifiers: [],
      quantity: line.quantity,
    });
  }
  const result = await pay(shop.ctx, shop.owner.id, order.id, {
    method: "cash",
    tendered: sen(1_000_000),
  });
  if (!result.closed) throw new Error("sale not closed");
  return order.id;
}

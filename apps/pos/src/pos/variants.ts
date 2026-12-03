import type { Product } from "@openkedai/db";

/**
 * Variants at the till (ADR 0040): a parent with active variants is one tile on the register's
 * grid that opens a choice of its variants; the variants themselves are left off the grid (a
 * search or a scan finds them directly).
 */

/** The grid's products: each parent once, its variants hidden; other products as they are. */
export function gridEntries(
  products: readonly Product[],
  groups: ReadonlyMap<string, readonly Product[]>,
): Product[] {
  if (groups.size === 0) return [...products];
  const hidden = new Set<string>();
  for (const variants of groups.values()) for (const variant of variants) hidden.add(variant.id);
  return products.filter((product) => !hidden.has(product.id));
}

export type VariantChoice = {
  product: Product;
  /** "Red / L", or the variant's name when it has no label. */
  label: string;
  /** On hand when the variant tracks stock (and the till shows stock), else null. */
  onHand: number | null;
};

/** A parent's variants for the choice, in till order, with their levels where tracked. */
export function variantChoices(
  parent: Pick<Product, "id">,
  groups: ReadonlyMap<string, readonly Product[]>,
  levels: ReadonlyMap<string, number> | null,
): VariantChoice[] {
  return (groups.get(parent.id) ?? []).map((product) => ({
    product,
    label: product.variantLabel?.trim() || product.name,
    onHand: levels && product.trackStock ? (levels.get(product.id) ?? 0) : null,
  }));
}

/** Whether `product` may become a variant of `parent` on the product form (one level only). */
export function parentChoices(
  products: readonly Product[],
  self: Pick<Product, "id"> | null,
): Product[] {
  const hasVariants = self !== null && products.some((product) => product.parentId === self.id);
  if (hasVariants) return [];
  return products.filter((product) => product.parentId === null && product.id !== self?.id);
}

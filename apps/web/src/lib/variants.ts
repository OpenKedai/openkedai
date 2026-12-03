/**
 * Variants on the menu (ADR 0040): items grouped under a parent. No `i18n` import, so the tests
 * run in Node.
 */

type Grouped = { id: string; parentId?: string | null; sortOrder: number };

/** Each parent's variants in their order (sort order, then as listed). */
export function variantsOf<T extends Grouped>(products: readonly T[]): Map<string, T[]> {
  const ids = new Set(products.map((product) => product.id));
  const groups = new Map<string, T[]>();
  for (const product of products) {
    if (!product.parentId || !ids.has(product.parentId)) continue;
    const list = groups.get(product.parentId) ?? [];
    list.push(product);
    groups.set(product.parentId, list);
  }
  for (const list of groups.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
  return groups;
}

/**
 * The menu list's rows: each item in the order given, its variants right under it (indented),
 * also when only a variant matched a search. A variant whose parent isn't on the menu any more
 * stands as an item of its own.
 */
export function withVariants<T extends Grouped>(
  shown: readonly T[],
  all: readonly T[],
): { product: T; variant: boolean }[] {
  const groups = variantsOf(all);
  const byId = new Map(all.map((product) => [product.id, product]));
  const shownIds = new Set(shown.map((product) => product.id));
  const isVariant = (product: T) => Boolean(product.parentId && byId.has(product.parentId));
  const rows: { product: T; variant: boolean }[] = [];
  const placed = new Set<string>();
  for (const product of shown) {
    const head = isVariant(product) ? (byId.get(product.parentId as string) as T) : product;
    if (placed.has(head.id)) continue;
    placed.add(head.id);
    rows.push({ product: head, variant: false });
    for (const variant of groups.get(head.id) ?? []) {
      // Under a parent that matched, all its variants; else only the ones that matched.
      if (shownIds.has(head.id) || shownIds.has(variant.id))
        rows.push({ product: variant, variant: true });
    }
  }
  return rows;
}

/**
 * Sort orders for a parent's variants after moving the one at `from` to `to`: each keeps a
 * distinct order from the lowest they had. Only the variants whose order changes are returned.
 */
export function reorder<T extends Grouped>(
  variants: readonly T[],
  from: number,
  to: number,
): { product: T; sortOrder: number }[] {
  if (to < 0 || to >= variants.length || from === to) return [];
  const list = [...variants];
  const [moved] = list.splice(from, 1);
  if (!moved) return [];
  list.splice(to, 0, moved);
  const base = Math.min(...variants.map((variant) => variant.sortOrder));
  return list.flatMap((product, index) =>
    product.sortOrder === base + index ? [] : [{ product, sortOrder: base + index }],
  );
}

/** Items stock is kept for: tracked, and not a parent with variants (its variants are). */
export function stockable<T extends Grouped & { trackStock?: boolean }>(
  products: readonly T[],
): T[] {
  const parents = variantsOf(products);
  return products.filter((product) => product.trackStock && !parents.has(product.id));
}

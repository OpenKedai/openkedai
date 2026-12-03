/**
 * Variants (ADR 0040): products grouped under a parent, one level only. Each variant is a whole
 * product (its own SKU, barcodes, price, stock and cost); a parent with active variants isn't
 * sold itself.
 */
import { MAX_STOCK_QUANTITY } from "@openkedai/core";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { products } from "../schema";
import type { Scope } from "./scope";

/** The longest variant label ("Red / L"), as the catalog sync checks it. */
export const MAX_VARIANT_LABEL = 60;

export type VariantProblem =
  | "variantOfVariant"
  | "parentHasVariants"
  | "parentMissing"
  | "selfParent";

/** A product's variant settings refused (`saveProduct`); `problem` says which rule. */
export class VariantError extends RangeError {
  readonly problem: VariantProblem;
  constructor(problem: VariantProblem) {
    super(`Variant rule broken: ${problem}`);
    this.problem = problem;
    this.name = "VariantError";
  }
}

type Grouped = {
  id: string;
  parentId: string | null;
  archivedAt: string | null;
  sortOrder: number;
  name: string;
};

/**
 * Parent id → its active variants, in sort order. A link to a missing or archived parent, or to
 * a parent that is itself a variant, is ignored (a sync may bring any of these).
 */
export function variantGroups<P extends Grouped>(list: readonly P[]): Map<string, P[]> {
  const byId = new Map(list.map((product) => [product.id, product]));
  const groups = new Map<string, P[]>();
  for (const product of list) {
    if (!product.parentId || product.archivedAt !== null) continue;
    const parent = byId.get(product.parentId);
    if (!parent || parent.archivedAt !== null || parent.parentId) continue;
    const group = groups.get(parent.id) ?? [];
    group.push(product);
    groups.set(parent.id, group);
  }
  for (const group of groups.values()) {
    group.sort(
      (a, b) => a.sortOrder - b.sortOrder || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  }
  return groups;
}

/** Whether a product is sold itself: not a parent with active variants. */
export function isSellable(
  product: Pick<Grouped, "id">,
  groups: ReadonlyMap<string, unknown[]>,
): boolean {
  return !groups.has(product.id);
}

/** Checks the variant fields and low-stock level a save gives, against the stored catalog. */
export async function checkVariantInput(
  db: SqliteDatabase,
  scope: Scope,
  input: {
    id?: string;
    parentId?: string | null;
    lowStock?: number | null;
    variantLabel?: string | null;
  },
): Promise<void> {
  if (input.variantLabel && input.variantLabel.trim().length > MAX_VARIANT_LABEL) {
    throw new RangeError(`A variant label is at most ${MAX_VARIANT_LABEL} characters`);
  }
  if (input.lowStock !== undefined && input.lowStock !== null) {
    const low = input.lowStock;
    if (!Number.isSafeInteger(low) || low < 0 || low > MAX_STOCK_QUANTITY) {
      throw new RangeError("A low-stock level is a whole, non-negative number of thousandths");
    }
  }
  if (!input.parentId) return;
  if (input.parentId === input.id) throw new VariantError("selfParent");
  const [parent] = await db
    .select({ parentId: products.parentId })
    .from(products)
    .where(
      and(
        eq(products.id, input.parentId),
        eq(products.tenantId, scope.tenantId),
        eq(products.outletId, scope.outletId),
        isNull(products.archivedAt),
      ),
    )
    .limit(1);
  if (!parent) throw new VariantError("parentMissing");
  if (parent.parentId) throw new VariantError("variantOfVariant");
  if (input.id) {
    const [child] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.parentId, input.id), isNull(products.archivedAt)))
      .limit(1);
    if (child) throw new VariantError("parentHasVariants");
  }
}

/** The active variants of these parents, to archive with them. */
export async function variantIdsOf(
  db: SqliteDatabase,
  parentIds: readonly string[],
): Promise<string[]> {
  if (parentIds.length === 0) return [];
  const rows = await db
    .select({ id: products.id })
    .from(products)
    .where(and(inArray(products.parentId, [...parentIds]), isNull(products.archivedAt)));
  return rows.map((row) => row.id);
}

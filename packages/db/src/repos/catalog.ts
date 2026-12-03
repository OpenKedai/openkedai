import {
  MAX_MEASURED_QUANTITY,
  MAX_SCALE_CODE,
  type MeasureUnit,
  normalizeSku,
} from "@openkedai/core";
import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { SqliteDatabase } from "../event-store/drizzle";
import {
  type areas,
  categories,
  type diningTables,
  type kitchenStations,
  modifierGroups,
  modifiers,
  productModifierGroups,
  products,
  type tenders,
} from "../schema";
import { activeCodesByProduct, archiveProductCodes, saveProductCodes } from "./barcodes";
import { newId, now, type Scope } from "./scope";
import { checkVariantInput, variantIdsOf } from "./variants";

export type Category = typeof categories.$inferSelect;
/** `barcodes` are the product's active codes, sorted (ADR 0038). */
export type Product = typeof products.$inferSelect & {
  modifierGroupIds: string[];
  barcodes: string[];
};
export type Modifier = typeof modifiers.$inferSelect;
export type ModifierGroup = typeof modifierGroups.$inferSelect & { modifiers: Modifier[] };

/** Everything the POS needs to sell: active categories, products and modifier groups, sorted. */
export type Catalog = {
  categories: Category[];
  products: Product[];
  modifierGroups: ModifierGroup[];
};

export async function loadCatalog(db: SqliteDatabase, scope: Scope): Promise<Catalog> {
  const [categoryRows, productRows, links, groupRows, modifierRows, codes] = await Promise.all([
    db
      .select()
      .from(categories)
      .where(active(categories, scope))
      .orderBy(asc(categories.sortOrder), asc(categories.name)),
    db
      .select()
      .from(products)
      .where(active(products, scope))
      .orderBy(asc(products.sortOrder), asc(products.name)),
    db
      .select()
      .from(productModifierGroups)
      .where(
        and(
          eq(productModifierGroups.tenantId, scope.tenantId),
          eq(productModifierGroups.outletId, scope.outletId),
        ),
      )
      .orderBy(asc(productModifierGroups.sortOrder)),
    db
      .select()
      .from(modifierGroups)
      .where(active(modifierGroups, scope))
      .orderBy(asc(modifierGroups.sortOrder), asc(modifierGroups.name)),
    db
      .select()
      .from(modifiers)
      .where(active(modifiers, scope))
      .orderBy(asc(modifiers.sortOrder), asc(modifiers.name)),
    activeCodesByProduct(db, scope),
  ]);
  const activeGroups = new Set(groupRows.map((group) => group.id));
  return {
    categories: categoryRows,
    products: productRows.map((product) => ({
      ...product,
      modifierGroupIds: links
        .filter((link) => link.productId === product.id && activeGroups.has(link.groupId))
        .map((link) => link.groupId),
      barcodes: codes.get(product.id) ?? [],
    })),
    modifierGroups: groupRows.map((group) => ({
      ...group,
      modifiers: modifierRows.filter((modifier) => modifier.groupId === group.id),
    })),
  };
}

export type CategoryInput = {
  id?: string;
  name: string;
  color?: string | null;
  sortOrder?: number;
};

export async function saveCategory(
  db: SqliteDatabase,
  scope: Scope,
  input: CategoryInput,
): Promise<string> {
  const id = input.id ?? newId();
  const values = { name: input.name, color: input.color ?? null, sortOrder: input.sortOrder ?? 0 };
  await db
    .insert(categories)
    .values({ id, ...scope, ...values, updatedAt: now() })
    .onConflictDoUpdate({ target: categories.id, set: { ...values, ...bump(categories) } });
  return id;
}

export type ProductInput = {
  id?: string;
  categoryId: string | null;
  name: string;
  price: number;
  taxCode: string;
  serviceCharge?: boolean;
  sendToKitchen?: boolean;
  sortOrder?: number;
  modifierGroupIds?: string[];
  /** The shop's code; null clears it, left out keeps it (ADR 0038). */
  sku?: string | null;
  /** The whole set of codes, already normalised; left out keeps them (ADR 0038). */
  barcodes?: string[];
  /** Ask for the price at the till; left out keeps it (off for a new product). */
  openPrice?: boolean;
  /** Sold by weight or length (ADR 0039); null: by the piece; left out keeps it. */
  unit?: MeasureUnit | null;
  /** Thousandths of the unit taken off a gross reading, 0 to 1,000,000; left out keeps it. */
  tare?: number;
  /** The scale's item code, 1 to 999,999; null clears it, left out keeps it. */
  scaleCode?: number | null;
  /** Show and warn about stock (ADR 0040); left out keeps it (off for a new product). */
  trackStock?: boolean;
  /** Thousandths at or below which it is low; null clears it, left out keeps it. */
  lowStock?: number | null;
  /** The product this is a variant of (one level); null clears it, left out keeps it. */
  parentId?: string | null;
  /** How the variant picker names it ("Red / L"); null clears it, left out keeps it. */
  variantLabel?: string | null;
};

/**
 * Saves a product. Codes aren't checked here: callers check `findCodeConflicts` first (the hub
 * and the device both do), since a sync must never fail on a uniqueness rule.
 */
export async function saveProduct(
  db: SqliteDatabase,
  scope: Scope,
  input: ProductInput,
): Promise<string> {
  if (!Number.isSafeInteger(input.price) || input.price < 0) {
    throw new RangeError("A price is a whole, non-negative number of sen");
  }
  await checkMeasure(db, input);
  await checkVariantInput(db, scope, input);
  const id = input.id ?? newId();
  const values = {
    categoryId: input.categoryId,
    name: input.name,
    price: input.price,
    taxCode: input.taxCode,
    serviceCharge: input.serviceCharge ?? true,
    sendToKitchen: input.sendToKitchen ?? true,
    sortOrder: input.sortOrder ?? 0,
    ...(input.sku !== undefined && { sku: input.sku === null ? null : normalizeSku(input.sku) }),
    ...(input.openPrice !== undefined && { openPrice: input.openPrice }),
    ...(input.unit !== undefined && { unit: input.unit }),
    ...(input.tare !== undefined && { tare: input.tare }),
    ...(input.scaleCode !== undefined && { scaleCode: input.scaleCode }),
    ...(input.trackStock !== undefined && { trackStock: input.trackStock }),
    ...(input.lowStock !== undefined && { lowStock: input.lowStock }),
    ...(input.parentId !== undefined && { parentId: input.parentId }),
    ...(input.variantLabel !== undefined && {
      variantLabel: input.variantLabel === null ? null : input.variantLabel.trim() || null,
    }),
  };
  await db
    .insert(products)
    .values({ id, ...scope, ...values, updatedAt: now() })
    .onConflictDoUpdate({ target: products.id, set: { ...values, ...bump(products) } });
  if (input.barcodes) await saveProductCodes(db, scope, id, input.barcodes);

  if (input.modifierGroupIds) {
    await db.delete(productModifierGroups).where(eq(productModifierGroups.productId, id));
    if (input.modifierGroupIds.length > 0) {
      await db.insert(productModifierGroups).values(
        input.modifierGroupIds.map((groupId, sortOrder) => ({
          productId: id,
          groupId,
          ...scope,
          sortOrder,
        })),
      );
    }
  }
  return id;
}

/**
 * ADR 0039's rules for a product's measure: a tare of 0 to 1,000,000 thousandths, a scale code
 * of 1 to 999,999, and never a unit with an open price, taking a field left out from the stored
 * product.
 */
async function checkMeasure(db: SqliteDatabase, input: ProductInput): Promise<void> {
  if (input.tare !== undefined) {
    if (!Number.isSafeInteger(input.tare) || input.tare < 0 || input.tare > MAX_MEASURED_QUANTITY) {
      throw new RangeError(`A tare is 0 to ${MAX_MEASURED_QUANTITY} thousandths`);
    }
  }
  if (input.scaleCode !== undefined && input.scaleCode !== null) {
    const code = input.scaleCode;
    if (!Number.isSafeInteger(code) || code < 1 || code > MAX_SCALE_CODE) {
      throw new RangeError(`A scale code is 1 to ${MAX_SCALE_CODE}`);
    }
  }
  let { unit, openPrice } = input;
  if (input.id && (unit === undefined || openPrice === undefined) && (unit || openPrice)) {
    const [stored] = await db
      .select({ unit: products.unit, openPrice: products.openPrice })
      .from(products)
      .where(eq(products.id, input.id))
      .limit(1);
    unit = unit === undefined ? stored?.unit : unit;
    openPrice = openPrice === undefined ? stored?.openPrice : openPrice;
  }
  if (unit && openPrice) {
    throw new RangeError("An item sold by weight or length can't be priced at the sale");
  }
}

export type ModifierGroupInput = {
  id?: string;
  name: string;
  minSelect?: number;
  maxSelect?: number;
  sortOrder?: number;
  modifiers: { id?: string; name: string; price: number; per?: "unit" | "line" }[];
};

/** Saves a group and its modifiers; modifiers left out of `input.modifiers` are archived. */
export async function saveModifierGroup(
  db: SqliteDatabase,
  scope: Scope,
  input: ModifierGroupInput,
): Promise<string> {
  const minSelect = input.minSelect ?? 0;
  const maxSelect = input.maxSelect ?? 1;
  if (minSelect < 0 || maxSelect < 1 || minSelect > maxSelect) {
    throw new RangeError("Expected 0 ≤ minimum ≤ maximum and a maximum of at least 1");
  }
  const id = input.id ?? newId();
  const values = { name: input.name, minSelect, maxSelect, sortOrder: input.sortOrder ?? 0 };
  await db
    .insert(modifierGroups)
    .values({ id, ...scope, ...values, updatedAt: now() })
    .onConflictDoUpdate({ target: modifierGroups.id, set: { ...values, ...bump(modifierGroups) } });

  const keep: string[] = [];
  for (const [sortOrder, modifier] of input.modifiers.entries()) {
    if (!Number.isSafeInteger(modifier.price))
      throw new RangeError("A price is a whole number of sen");
    const modifierId = modifier.id ?? newId();
    keep.push(modifierId);
    const modifierValues = {
      name: modifier.name,
      price: modifier.price,
      per: modifier.per ?? "unit",
      sortOrder,
      archivedAt: null,
    };
    await db
      .insert(modifiers)
      .values({ id: modifierId, ...scope, groupId: id, ...modifierValues, updatedAt: now() })
      .onConflictDoUpdate({ target: modifiers.id, set: { ...modifierValues, ...bump(modifiers) } });
  }
  await db
    .update(modifiers)
    .set({ archivedAt: now(), ...bump(modifiers) })
    .where(
      and(eq(modifiers.groupId, id), isNull(modifiers.archivedAt), notInArray(modifiers.id, keep)),
    );
  return id;
}

type ArchivableTable =
  | typeof categories
  | typeof products
  | typeof modifierGroups
  | typeof areas
  | typeof diningTables
  | typeof kitchenStations
  | typeof tenders;

/**
 * Hides a category, product, modifier group, area, table, kitchen station or payment type
 * without deleting it (past orders keep their own copies of names and prices). An archived
 * product's barcodes are archived with it, so another product can take them, and so are its
 * variants (ADR 0040).
 */
export async function archive(
  db: SqliteDatabase,
  scope: Scope,
  table: ArchivableTable,
  ids: string[],
) {
  if (ids.length === 0) return;
  if (table === products) ids = [...new Set([...ids, ...(await variantIdsOf(db, ids))])];
  await db
    .update(table)
    .set({ archivedAt: now(), ...bump(table) })
    .where(
      and(
        eq(table.tenantId, scope.tenantId),
        eq(table.outletId, scope.outletId),
        inArray(table.id, ids),
      ),
    );
  if (table === products) await archiveProductCodes(db, ids);
}

/** True when the catalog has no categories or products yet (a fresh install). */
export async function isCatalogEmpty(db: SqliteDatabase, scope: Scope): Promise<boolean> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(products)
    .where(and(eq(products.tenantId, scope.tenantId), eq(products.outletId, scope.outletId)));
  return (row?.count ?? 0) === 0;
}

type VersionedTable = SQLiteTable & { version: SQLiteColumn };

function bump(table: VersionedTable) {
  return { version: sql`${table.version} + 1`, updatedAt: now() };
}

type ScopedTable = typeof categories | typeof products | typeof modifierGroups | typeof modifiers;

function active(table: ScopedTable, scope: Scope) {
  return and(
    eq(table.tenantId, scope.tenantId),
    eq(table.outletId, scope.outletId),
    isNull(table.archivedAt),
  );
}

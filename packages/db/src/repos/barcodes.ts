import { skuKey } from "@openkedai/core";
import { and, asc, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { productBarcodes, products } from "../schema";
import { now, type Scope } from "./scope";

/** Codes per `IN (…)`, under SQLite's lowest variable limit. */
const IN_CHUNK = 400;

/** A GLOB matching text with any character outside printable ASCII. */
const NON_ASCII = "*[^ -~]*";

/**
 * The id of a barcode's row (ADR 0038): the outlet and the code, so two devices giving one code
 * to two products write the same row and the first to reach the hub wins.
 */
export function barcodeRowId(outletId: string, code: string): string {
  return `${outletId}:${code}`;
}

/**
 * Makes `codes` (already normalised) the product's whole set: each is given to the product
 * (taken from another product if it held it, revived if archived), and the product's other codes
 * are archived. Rows that already say so are left alone, so their version doesn't move.
 */
export async function saveProductCodes(
  db: SqliteDatabase,
  scope: Scope,
  productId: string,
  codes: readonly string[],
): Promise<void> {
  const unique = [...new Set(codes)];
  for (const code of unique) {
    const values = { productId, archivedAt: null };
    await db
      .insert(productBarcodes)
      .values({
        id: barcodeRowId(scope.outletId, code),
        ...scope,
        code,
        ...values,
        updatedAt: now(),
      })
      .onConflictDoUpdate({
        target: productBarcodes.id,
        set: { ...values, version: sql`${productBarcodes.version} + 1`, updatedAt: now() },
        setWhere: or(
          ne(productBarcodes.productId, productId),
          isNotNull(productBarcodes.archivedAt),
        ),
      });
  }
  await db
    .update(productBarcodes)
    .set({ archivedAt: now(), version: sql`${productBarcodes.version} + 1`, updatedAt: now() })
    .where(
      and(
        eq(productBarcodes.productId, productId),
        isNull(productBarcodes.archivedAt),
        ...(unique.length > 0 ? [notInArray(productBarcodes.code, unique)] : []),
      ),
    );
}

/** Archives the active codes of these products, freeing them (when the products are archived). */
export async function archiveProductCodes(
  db: SqliteDatabase,
  productIds: readonly string[],
): Promise<void> {
  for (let start = 0; start < productIds.length; start += IN_CHUNK) {
    const chunk = productIds.slice(start, start + IN_CHUNK);
    await db
      .update(productBarcodes)
      .set({ archivedAt: now(), version: sql`${productBarcodes.version} + 1`, updatedAt: now() })
      .where(and(inArray(productBarcodes.productId, chunk), isNull(productBarcodes.archivedAt)));
  }
}

/** Active codes of the outlet's products, by product id, each list sorted. */
export async function activeCodesByProduct(
  db: SqliteDatabase,
  scope: Scope,
): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ productId: productBarcodes.productId, code: productBarcodes.code })
    .from(productBarcodes)
    .where(
      and(
        eq(productBarcodes.tenantId, scope.tenantId),
        eq(productBarcodes.outletId, scope.outletId),
        isNull(productBarcodes.archivedAt),
      ),
    )
    .orderBy(asc(productBarcodes.code));
  const byProduct = new Map<string, string[]>();
  for (const { productId, code } of rows) {
    const list = byProduct.get(productId);
    if (list) list.push(code);
    else byProduct.set(productId, [code]);
  }
  return byProduct;
}

export type CodeConflict = {
  /** `scaleCode`: the scale's item code (ADR 0039), as digits in `code`. */
  kind: "barcode" | "sku" | "scaleCode";
  code: string;
  productId: string;
  productName: string;
};

/**
 * Codes another active product of the outlet already holds: the SKU (compared without case)
 * first, then barcodes in the order given. `productId` is the product being saved, whose own
 * codes are no conflict. Archived codes and codes of archived products are free.
 */
export async function findCodeConflicts(
  db: SqliteDatabase,
  scope: Scope,
  input: {
    productId?: string;
    sku?: string | null;
    barcodes: readonly string[];
    scaleCode?: number | null;
  },
): Promise<CodeConflict[]> {
  const conflicts: CodeConflict[] = [];
  const notSelf = input.productId === undefined ? [] : [ne(products.id, input.productId)];
  const activeProduct = and(
    eq(products.tenantId, scope.tenantId),
    eq(products.outletId, scope.outletId),
    isNull(products.archivedAt),
    ...notSelf,
  );
  if (input.sku) {
    const key = skuKey(input.sku);
    // SQLite's upper() folds ASCII only, so SKUs with other letters are compared here, with
    // core's skuKey, like the import and the till's code index do.
    const found = await db
      .select({ id: products.id, name: products.name, sku: products.sku })
      .from(products)
      .where(
        and(
          activeProduct,
          or(sql`upper(${products.sku}) = ${key}`, sql`${products.sku} GLOB ${NON_ASCII}`),
        ),
      )
      .orderBy(asc(products.name));
    for (const product of found.filter((row) => row.sku !== null && skuKey(row.sku) === key)) {
      conflicts.push({
        kind: "sku",
        code: input.sku,
        productId: product.id,
        productName: product.name,
      });
    }
  }
  const held = new Map<string, { id: string; name: string }>();
  for (let start = 0; start < input.barcodes.length; start += IN_CHUNK) {
    const chunk = input.barcodes.slice(start, start + IN_CHUNK);
    const found = await db
      .select({ code: productBarcodes.code, id: products.id, name: products.name })
      .from(productBarcodes)
      .innerJoin(products, eq(products.id, productBarcodes.productId))
      .where(
        and(
          activeProduct,
          eq(productBarcodes.outletId, scope.outletId),
          isNull(productBarcodes.archivedAt),
          inArray(productBarcodes.code, chunk),
        ),
      );
    for (const row of found) held.set(row.code, { id: row.id, name: row.name });
  }
  for (const code of input.barcodes) {
    const product = held.get(code);
    if (product) {
      conflicts.push({ kind: "barcode", code, productId: product.id, productName: product.name });
    }
  }
  if (input.scaleCode !== undefined && input.scaleCode !== null) {
    const found = await db
      .select({ id: products.id, name: products.name })
      .from(products)
      .where(and(activeProduct, eq(products.scaleCode, input.scaleCode)))
      .orderBy(asc(products.name));
    for (const product of found) {
      conflicts.push({
        kind: "scaleCode",
        code: String(input.scaleCode),
        productId: product.id,
        productName: product.name,
      });
    }
  }
  return conflicts;
}

/** Scale codes more than one active product of the outlet has (two offline devices; ADR 0039). */
export async function duplicateScaleCodes(db: SqliteDatabase, scope: Scope): Promise<number[]> {
  const rows = await db
    .select({ scaleCode: products.scaleCode })
    .from(products)
    .where(
      and(
        eq(products.tenantId, scope.tenantId),
        eq(products.outletId, scope.outletId),
        isNull(products.archivedAt),
        isNotNull(products.scaleCode),
      ),
    );
  const counts = new Map<number, number>();
  for (const { scaleCode } of rows) {
    counts.set(scaleCode as number, (counts.get(scaleCode as number) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, n]) => n > 1)
    .map(([code]) => code)
    .sort((a, b) => a - b);
}

/** SKUs that more than one active product of the outlet has (two offline devices; ADR 0038). */
export async function duplicateSkus(db: SqliteDatabase, scope: Scope): Promise<string[]> {
  const rows = await db
    .select({ sku: products.sku })
    .from(products)
    .where(
      and(
        eq(products.tenantId, scope.tenantId),
        eq(products.outletId, scope.outletId),
        isNull(products.archivedAt),
        isNotNull(products.sku),
      ),
    );
  // Grouped by core's skuKey, not SQLite's upper(), which folds ASCII only.
  const counts = new Map<string, number>();
  for (const { sku } of rows) {
    const key = skuKey(sku as string);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, n]) => n > 1)
    .map(([key]) => key)
    .sort();
}

/** Barcode rows by id, archived ones included (the sync engine checks who won a code). */
export async function getBarcodeRows(
  db: SqliteDatabase,
  ids: readonly string[],
): Promise<(typeof productBarcodes.$inferSelect)[]> {
  const rows: (typeof productBarcodes.$inferSelect)[] = [];
  for (let start = 0; start < ids.length; start += IN_CHUNK) {
    const chunk = ids.slice(start, start + IN_CHUNK);
    rows.push(
      ...(await db.select().from(productBarcodes).where(inArray(productBarcodes.id, chunk))),
    );
  }
  return rows;
}

/**
 * Every code of the outlet, archived ones included (ADR 0042): the counter shop-made codes count
 * on, so a code once given is never made again.
 */
export async function outletCodes(db: SqliteDatabase, scope: Scope): Promise<string[]> {
  const rows = await db
    .select({ code: productBarcodes.code })
    .from(productBarcodes)
    .where(
      and(
        eq(productBarcodes.tenantId, scope.tenantId),
        eq(productBarcodes.outletId, scope.outletId),
      ),
    );
  return rows.map((row) => row.code);
}

/** When each product's barcode rows last changed (archived rows included), by product id. */
export async function codesChangedAt(
  db: SqliteDatabase,
  scope: Scope,
): Promise<Map<string, string>> {
  const rows = await db
    .select({ productId: productBarcodes.productId, updatedAt: productBarcodes.updatedAt })
    .from(productBarcodes)
    .where(
      and(
        eq(productBarcodes.tenantId, scope.tenantId),
        eq(productBarcodes.outletId, scope.outletId),
      ),
    );
  const latest = new Map<string, string>();
  for (const { productId, updatedAt } of rows) {
    const known = latest.get(productId);
    if (!known || Date.parse(updatedAt) > Date.parse(known)) latest.set(productId, updatedAt);
  }
  return latest;
}

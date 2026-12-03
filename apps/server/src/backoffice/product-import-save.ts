import { barcodeRowId, newId, type Scope, type SqliteDatabase, schema } from "@openkedai/db";
import { and, eq, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import type { ImportPlan, ImportRow } from "./product-csv";

export type ImportResult = {
  created: number;
  updated: number;
  unchanged: number;
  categoriesCreated: number;
};

/**
 * Saves a checked import plan (no file or row errors) in one transaction on the hub's
 * better-sqlite3 database: every row or none. Drizzle runs a better-sqlite3 transaction
 * synchronously, so every statement here is a synchronous `.run()`: an awaited one would end
 * the transaction early. `nextSortOrder` puts new products after the menu's, in file order.
 */
export function saveImport(
  db: SqliteDatabase,
  scope: Scope,
  plan: ImportPlan,
  categories: readonly { id: string; name: string }[],
  nextSortOrder: number,
  /** For tests: runs before each product is written, to fail half way. */
  beforeProduct: (index: number) => void = () => {},
  /**
   * ADR 0040: who saves costs, and `saved` for each row with its product id (created ones
   * included), for the stock counts written after the transaction.
   */
  stock: { staffId?: string; saved?: (row: ImportRow, productId: string) => void } = {},
): ImportResult {
  if (plan.fileErrors.length > 0 || plan.summary.error > 0) {
    throw new Error("An import with errors can't be saved");
  }
  const result = db.transaction(
    (tx) => {
      const at = new Date().toISOString();
      const bump = <T extends typeof schema.products | typeof schema.productBarcodes>(
        table: T,
      ) => ({
        version: sql`${table.version} + 1`,
        updatedAt: at,
      });
      const categoryIds = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));
      for (const [index, name] of plan.summary.newCategories.entries()) {
        const id = newId();
        tx.insert(schema.categories)
          .values({ id, ...scope, name, sortOrder: categories.length + index + 1, updatedAt: at })
          .run();
        categoryIds.set(name.toLowerCase(), id);
      }
      let sortOrder = nextSortOrder;
      const counts: ImportResult = {
        created: 0,
        updated: 0,
        unchanged: 0,
        categoriesCreated: plan.summary.newCategories.length,
      };
      const savedIds = new Map<number, string>();
      const parentLinks: { productId: string; parent: string }[] = [];
      const afterProduct = (row: ImportRow, productId: string) => {
        savedIds.set(row.line, productId);
        if (row.cost !== undefined) saveCost(tx, scope, productId, row.cost, at, stock.staffId);
      };
      for (const [index, row] of plan.rows.entries()) {
        if (row.action === "unchanged") {
          counts.unchanged += 1;
          if (row.productId) afterProduct(row, row.productId);
          continue;
        }
        beforeProduct(index);
        const { values } = row;
        const fields = {
          name: values.name,
          categoryId: values.category
            ? (categoryIds.get(values.category.toLowerCase()) ?? null)
            : null,
          price: values.price as number,
          taxCode: values.taxCode,
          sku: values.sku,
          openPrice: values.openPrice,
          serviceCharge: values.serviceCharge,
          sendToKitchen: values.sendToKitchen,
          unit: values.unit,
          tare: values.tare,
          scaleCode: values.scaleCode,
          trackStock: values.trackStock,
          lowStock: values.lowStock,
          // A parent the file creates gets its id below, once every row has one.
          parentId: values.parentId?.startsWith("line:") ? null : values.parentId,
          variantLabel: values.variantLabel,
        };
        let productId = row.productId;
        if (row.action === "create" || !productId) {
          productId = newId();
          tx.insert(schema.products)
            .values({ id: productId, ...scope, ...fields, sortOrder: sortOrder++, updatedAt: at })
            .run();
          counts.created += 1;
        } else {
          tx.update(schema.products)
            .set({ ...fields, ...bump(schema.products) })
            .where(eq(schema.products.id, productId))
            .run();
          counts.updated += 1;
        }
        const codes = schema.productBarcodes;
        for (const code of values.barcodes) {
          tx.insert(codes)
            .values({
              id: barcodeRowId(scope.outletId, code),
              ...scope,
              productId,
              code,
              updatedAt: at,
            })
            .onConflictDoUpdate({
              target: codes.id,
              set: { productId, archivedAt: null, ...bump(codes) },
              setWhere: or(ne(codes.productId, productId), isNotNull(codes.archivedAt)),
            })
            .run();
        }
        tx.update(codes)
          .set({ archivedAt: at, ...bump(codes) })
          .where(
            and(
              eq(codes.productId, productId),
              isNull(codes.archivedAt),
              ...(values.barcodes.length > 0 ? [notInArray(codes.code, values.barcodes)] : []),
            ),
          )
          .run();
        if (values.parentId?.startsWith("line:")) {
          parentLinks.push({ productId, parent: values.parentId });
        }
        afterProduct(row, productId);
      }
      for (const { productId, parent } of parentLinks) {
        const parentId = savedIds.get(Number(parent.slice("line:".length)));
        tx.update(schema.products)
          .set({ parentId: parentId ?? null })
          .where(eq(schema.products.id, productId))
          .run();
      }
      for (const row of plan.rows) {
        const productId = savedIds.get(row.line);
        if (productId) stock.saved?.(row, productId);
      }
      return counts;
    },
    { behavior: "immediate" },
  );
  if (result instanceof Promise) throw new Error("The import needs a synchronous database");
  return result;
}

/** A product's new cost, inside the import's transaction (hub only, ADR 0040). */
function saveCost(
  tx: Pick<SqliteDatabase, "insert">,
  scope: Scope,
  productId: string,
  cost: number,
  at: string,
  staffId = "import",
): void {
  const values = { ...scope, cost, updatedAt: at, updatedBy: staffId };
  tx.insert(schema.productCosts)
    .values({ productId, ...values })
    .onConflictDoUpdate({ target: schema.productCosts.productId, set: values })
    .run();
  tx.insert(schema.productCostChanges)
    .values({ id: newId(), ...scope, productId, cost, source: "import", staffId, at })
    .run();
}

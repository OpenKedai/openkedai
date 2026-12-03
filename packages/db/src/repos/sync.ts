import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import {
  areas,
  categories,
  devices,
  diningTables,
  kitchenStations,
  modifierGroups,
  modifiers,
  organizations,
  outlets,
  productBarcodes,
  productModifierGroups,
  products,
  staff,
  tenders,
} from "../schema";
import { settleOutletRow } from "./organization";
import { rowsPerStatement, type Write, type WriteGroup, writeInSteps } from "./pace";

/**
 * Catalog, staff and settings sync between devices and a hub (ADR 0019). These
 * are versioned rows, not events: a row with a higher `version` replaces a
 * lower one, and rows are archived, never deleted.
 */

/** The legal entity above the outlet (ADR 0033). */
export type OrganizationRow = typeof organizations.$inferSelect;
/** `organizationId` is null in a row from a hub from before ADR 0033. */
export type OutletRow = typeof outlets.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type ProductRow = typeof products.$inferSelect & { modifierGroupIds: string[] };
/** One barcode of a product (ADR 0038); its id is `<outletId>:<code>`. */
export type BarcodeRow = typeof productBarcodes.$inferSelect;
export type ModifierGroupRow = typeof modifierGroups.$inferSelect;
export type ModifierRow = typeof modifiers.$inferSelect;
/** Includes the PIN hash, so staff can sign in on any device while it is offline. */
export type StaffRow = typeof staff.$inferSelect;
export type AreaRow = typeof areas.$inferSelect;
export type TableRow = typeof diningTables.$inferSelect;
export type StationRow = typeof kitchenStations.$inferSelect;
export type TenderRow = typeof tenders.$inferSelect;
/** Devices sync only who they are; receipt counters stay on each device. */
export type DeviceInfo = Pick<
  typeof devices.$inferSelect,
  "id" | "tenantId" | "outletId" | "code" | "name" | "createdAt"
>;

export type CatalogRows = {
  /** Only the hub's go anywhere: devices don't send them (ADR 0033). */
  organizations: OrganizationRow[];
  outlets: OutletRow[];
  categories: CategoryRow[];
  modifierGroups: ModifierGroupRow[];
  products: ProductRow[];
  /** Products' barcodes (ADR 0038), archived ones included. */
  barcodes: BarcodeRow[];
  modifiers: ModifierRow[];
  staff: StaffRow[];
  /** The floor plan (ADR 0025). */
  areas: AreaRow[];
  tables: TableRow[];
  /** Kitchen display stations (ADR 0026). */
  stations: StationRow[];
  /** Payment types the owner defines (M12). */
  tenders: TenderRow[];
  devices: DeviceInfo[];
};

export const EMPTY_CATALOG_ROWS: CatalogRows = {
  organizations: [],
  outlets: [],
  categories: [],
  modifierGroups: [],
  products: [],
  barcodes: [],
  modifiers: [],
  staff: [],
  areas: [],
  tables: [],
  stations: [],
  tenders: [],
  devices: [],
};

/** A row not kept because the other side already has the same or a newer version. */
export type StaleRow = { table: keyof CatalogRows; id: string };

const IN_CHUNK = 400;

/**
 * A tenant's rows, archived ones included. With `changedAfter` (an ISO time),
 * only versioned rows whose `updatedAt` is later, and no devices or
 * organizations: what a device pushes after editing (ADR 0033).
 */
export async function exportCatalogRows(
  db: SqliteDatabase,
  tenantId: string,
  changedAfter?: string,
): Promise<CatalogRows> {
  const changed = <T extends VersionedTable>(table: T) =>
    changedAfter === undefined
      ? eq(table.tenantId, tenantId)
      : and(eq(table.tenantId, tenantId), gt(table.updatedAt, changedAfter));

  const [
    organizationRows,
    outletRows,
    categoryRows,
    groupRows,
    productRows,
    barcodeRows,
    modifierRows,
    staffRows,
    areaRows,
    tableRows,
    stationRows,
    tenderRows,
  ] = await Promise.all([
    changedAfter === undefined
      ? db.select().from(organizations).where(eq(organizations.tenantId, tenantId))
      : [],
    db.select().from(outlets).where(changed(outlets)),
    db.select().from(categories).where(changed(categories)),
    db.select().from(modifierGroups).where(changed(modifierGroups)),
    db.select().from(products).where(changed(products)),
    db.select().from(productBarcodes).where(changed(productBarcodes)),
    db.select().from(modifiers).where(changed(modifiers)),
    db.select().from(staff).where(changed(staff)),
    db.select().from(areas).where(changed(areas)),
    db.select().from(diningTables).where(changed(diningTables)),
    db.select().from(kitchenStations).where(changed(kitchenStations)),
    db.select().from(tenders).where(changed(tenders)),
  ]);
  const links = await linksOf(
    db,
    productRows.map((product) => product.id),
  );
  const deviceRows =
    changedAfter === undefined
      ? await db
          .select({
            id: devices.id,
            tenantId: devices.tenantId,
            outletId: devices.outletId,
            code: devices.code,
            name: devices.name,
            createdAt: devices.createdAt,
          })
          .from(devices)
          .where(eq(devices.tenantId, tenantId))
      : [];
  return {
    organizations: organizationRows,
    outlets: outletRows,
    categories: categoryRows,
    modifierGroups: groupRows,
    products: productRows.map((product) => ({
      ...product,
      modifierGroupIds: links.get(product.id) ?? [],
    })),
    barcodes: barcodeRows,
    modifiers: modifierRows,
    staff: staffRows,
    areas: areaRows,
    tables: tableRows,
    stations: stationRows,
    tenders: tenderRows,
    devices: deviceRows,
  };
}

/**
 * Stores rows from the other side.
 *
 * - `hub`: keeps an incoming row only when its version is higher than the
 *   stored one (or it is new), so the first change to reach the hub wins.
 * - `device`: takes the hub's row unless the device's own is newer (changed
 *   here and not pushed yet). A row whose version and `updatedAt` both match the
 *   stored one is skipped, so a whole-catalog pull rewrites only what changed.
 *
 * A barcode row whose product isn't stored is not kept (reported stale), so a
 * foreign key never fails a sync.
 *
 * A product's modifier groups travel with it and are replaced with it. The
 * organization that owns an outlet and its profile are the hub's: a hub ignores
 * the organizations a device sends (`settleOutletRow`, ADR 0033).
 */
export async function applyCatalogRows(
  db: SqliteDatabase,
  rows: CatalogRows,
  mode: "hub" | "device",
): Promise<{ applied: number; stale: StaleRow[] }> {
  const keep = (incoming: number, stored: number | undefined) =>
    stored === undefined || (mode === "hub" ? incoming > stored : incoming >= stored);
  const same = (row: { version: number; updatedAt: string }, stored: Stored | undefined) =>
    mode === "device" && stored?.version === row.version && stored.updatedAt === row.updatedAt;
  const result = { applied: 0, stale: [] as StaleRow[] };

  // Parents before children, so references always point at a stored row.
  const tables = [
    ["organizations", organizations],
    ["outlets", outlets],
    ["categories", categories],
    ["modifierGroups", modifierGroups],
    ["products", products],
    ["barcodes", productBarcodes],
    ["modifiers", modifiers],
    ["staff", staff],
    ["areas", areas],
    ["tables", diningTables],
    ["stations", kitchenStations],
    ["tenders", tenders],
  ] as const;
  for (const [name, table] of tables) {
    const incoming = rows[name] as readonly ({
      id: string;
      version: number;
      updatedAt: string;
    } & object)[];
    if (incoming.length === 0 || (name === "organizations" && mode === "hub")) continue;
    const stored = await versionsOf(
      db,
      table,
      incoming.map((row) => row.id),
    );
    const productsKnown =
      name === "barcodes"
        ? await existingIds(
            db,
            products,
            (incoming as readonly BarcodeRow[]).map((row) => row.productId),
          )
        : undefined;
    // Rows this side doesn't have yet are inserted many to a statement: a first catalog of
    // thousands of products is mostly these (ADR 0038 measured it).
    const fresh = new Map<string, object>();
    const freshLinks = new Map<string, (typeof productModifierGroups.$inferInsert)[]>();
    // Written a step at a time once the table's rows are sorted (`pace.ts`). A product and its
    // option links are one group: the links have no version, so a retry that finds the product
    // stored would never write them.
    const writes: (Write | WriteGroup)[] = [];
    for (const row of incoming) {
      const storedRow = stored.get(row.id);
      if (same(row, storedRow)) continue;
      const orphan = productsKnown && !productsKnown.has((row as BarcodeRow).productId);
      if (orphan || !keep(row.version, storedRow?.version)) {
        result.stale.push({ table: name, id: row.id });
        continue;
      }
      result.applied += 1;
      if (name === "products") {
        const { modifierGroupIds, ...product } = row as ProductRow;
        const links = modifierGroupIds.map((groupId, sortOrder) => ({
          productId: product.id,
          groupId,
          tenantId: product.tenantId,
          outletId: product.outletId,
          sortOrder,
        }));
        if (!storedRow) {
          if (!fresh.has(product.id)) freshLinks.set(product.id, links);
          fresh.set(product.id, product);
          continue;
        }
        // The links are replaced only if this row was written: between two steps the back
        // office (or the till's own settings) may have saved the product again.
        const written = sql`exists (select 1 from ${products} where ${products.id} = ${product.id} and ${products.version} = ${product.version} and ${products.updatedAt} = ${product.updatedAt})`;
        writes.push([
          upsert(products, product, mode),
          {
            values: 4,
            query: (tx) =>
              tx
                .delete(productModifierGroups)
                .where(and(eq(productModifierGroups.productId, product.id), written)),
          },
          ...links.map(
            (link): Write => ({
              values: 8,
              query: (tx) => ({
                run: () =>
                  tx.run(
                    sql`insert into ${productModifierGroups} (product_id, group_id, tenant_id, outlet_id, sort_order) select ${link.productId}, ${link.groupId}, ${link.tenantId}, ${link.outletId}, ${link.sortOrder} where ${written}`,
                  ),
              }),
            }),
          ),
        ]);
      } else if (name === "outlets") {
        writes.push(upsert(outlets, await settleOutletRow(db, row as OutletRow, mode), mode));
      } else if (!storedRow && name !== "organizations") {
        fresh.set(row.id, row);
      } else {
        writes.push(upsert(table, row, mode));
      }
    }
    if (name === "products") {
      // New products a statement's worth at a time, each batch with its links.
      const rows = [...fresh.values()];
      const size = rows[0] ? rowsPerStatement(Object.keys(rows[0]).length) : 1;
      for (let start = 0; start < rows.length; start += size) {
        const batch = rows.slice(start, start + size);
        const links = batch.flatMap((row) => freshLinks.get((row as { id: string }).id) ?? []);
        writes.push([...insertMany(table, batch), ...insertMany(productModifierGroups, links)]);
      }
    } else {
      writes.push(...insertMany(table, [...fresh.values()]));
    }
    await writeInSteps(db, writes);
  }

  await writeInSteps(
    db,
    rows.devices.map((device) => ({
      values: Object.keys(device).length,
      query: (tx) =>
        tx
          .insert(devices)
          .values(device)
          .onConflictDoUpdate({
            target: devices.id,
            set: { code: device.code, name: device.name },
          }),
    })),
  );
  return result;
}

type VersionedTable =
  | typeof organizations
  | typeof outlets
  | typeof categories
  | typeof modifierGroups
  | typeof products
  | typeof productBarcodes
  | typeof modifiers
  | typeof staff
  | typeof areas
  | typeof diningTables
  | typeof kitchenStations
  | typeof tenders;

type Stored = { version: number; updatedAt: string };

async function versionsOf(
  db: SqliteDatabase,
  table: VersionedTable,
  ids: readonly string[],
): Promise<Map<string, Stored>> {
  const versions = new Map<string, Stored>();
  for (let start = 0; start < ids.length; start += IN_CHUNK) {
    const chunk = ids.slice(start, start + IN_CHUNK);
    const found = await db
      .select({ id: table.id, version: table.version, updatedAt: table.updatedAt })
      .from(table)
      .where(inArray(table.id, chunk));
    for (const { id, version, updatedAt } of found) versions.set(id, { version, updatedAt });
  }
  return versions;
}

async function existingIds(
  db: SqliteDatabase,
  table: typeof products,
  ids: readonly string[],
): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  const found = new Set<string>();
  for (let start = 0; start < unique.length; start += IN_CHUNK) {
    const chunk = unique.slice(start, start + IN_CHUNK);
    const rows = await db.select({ id: table.id }).from(table).where(inArray(table.id, chunk));
    for (const { id } of rows) found.add(id);
  }
  return found;
}

/** Multi-row INSERTs of the rows, each under `VALUES_PER_STATEMENT` values. */
function insertMany(
  table: VersionedTable | typeof productModifierGroups,
  rows: readonly object[],
): Write[] {
  const [first] = rows;
  if (!first) return [];
  const columns = Object.keys(first).length;
  const size = rowsPerStatement(columns);
  const writes: Write[] = [];
  for (let start = 0; start < rows.length; start += size) {
    const chunk = rows.slice(start, start + size);
    writes.push({
      values: chunk.length * columns,
      // biome-ignore lint/suspicious/noExplicitAny: one code path for every table
      query: (tx) => tx.insert(table).values(chunk as any),
    });
  }
  return writes;
}

/**
 * Writes a row unless the stored one became newer since the versions were read: steps yield
 * between them (`pace.ts`), so the back office or the till may save the same row meanwhile.
 * The same rule as `keep`: a hub takes only a higher version, a device the hub's equal one too.
 */
function upsert(table: VersionedTable, row: object, mode: "hub" | "device"): Write {
  // biome-ignore lint/suspicious/noExplicitAny: one code path for nine tables with the same keys
  const values = row as any;
  const newer =
    mode === "hub"
      ? sql`${table.version} < excluded.version`
      : sql`${table.version} <= excluded.version`;
  return {
    values: Object.keys(row).length * 2,
    query: (tx) =>
      tx
        .insert(table)
        .values(values)
        .onConflictDoUpdate({ target: table.id, set: values, setWhere: newer }),
  };
}

async function linksOf(db: SqliteDatabase, productIds: readonly string[]) {
  const links = new Map<string, string[]>();
  for (let start = 0; start < productIds.length; start += IN_CHUNK) {
    const chunk = productIds.slice(start, start + IN_CHUNK);
    const found = await db
      .select()
      .from(productModifierGroups)
      .where(inArray(productModifierGroups.productId, chunk))
      .orderBy(productModifierGroups.sortOrder);
    for (const link of found) {
      links.set(link.productId, [...(links.get(link.productId) ?? []), link.groupId]);
    }
  }
  return links;
}

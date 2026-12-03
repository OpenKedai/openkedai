import { eq, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { devices, outlets } from "../schema";
import { ensureOrganization } from "./organization";
import { newId, now } from "./scope";

export type Outlet = typeof outlets.$inferSelect;
export type OutletInput = Omit<typeof outlets.$inferInsert, "version" | "updatedAt" | "archivedAt">;
/** The business profile and its organization change through `saveBusinessProfile` (ADR 0033). */
export type OutletChanges = Partial<
  Omit<OutletInput, "id" | "tenantId" | "businessProfile" | "organizationId">
>;
export type Device = typeof devices.$inferSelect;

export async function getOutlet(db: SqliteDatabase, id: string): Promise<Outlet | undefined> {
  const [row] = await db.select().from(outlets).where(eq(outlets.id, id)).limit(1);
  return row;
}

/** Creates an outlet, owned by the tenant's first organization unless another is given. */
export async function createOutlet(db: SqliteDatabase, input: OutletInput): Promise<Outlet> {
  const organizationId =
    input.organizationId ??
    (await ensureOrganization(db, input.tenantId, input.businessProfile ?? null));
  const [row] = await db
    .insert(outlets)
    .values({ ...input, organizationId, updatedAt: now() })
    .returning();
  return row as Outlet;
}

export async function updateOutlet(
  db: SqliteDatabase,
  id: string,
  changes: OutletChanges,
): Promise<Outlet> {
  const [row] = await db
    .update(outlets)
    .set({ ...changes, version: sql`${outlets.version} + 1`, updatedAt: now() })
    .where(eq(outlets.id, id))
    .returning();
  if (!row) throw new Error(`Outlet ${id} not found`);
  return row;
}

export async function getDevice(db: SqliteDatabase, id: string): Promise<Device | undefined> {
  const [row] = await db.select().from(devices).where(eq(devices.id, id)).limit(1);
  return row;
}

export async function createDevice(
  db: SqliteDatabase,
  input: { tenantId: string; outletId: string; code: string; name: string; id?: string },
): Promise<Device> {
  const [row] = await db
    .insert(devices)
    .values({ id: input.id ?? newId(), ...input, createdAt: now() })
    .returning();
  return row as Device;
}

export async function updateDevice(
  db: SqliteDatabase,
  id: string,
  changes: { code?: string; name?: string },
): Promise<Device> {
  const [row] = await db.update(devices).set(changes).where(eq(devices.id, id)).returning();
  if (!row) throw new Error(`Device ${id} not found`);
  return row;
}

/**
 * Takes the next receipt number for a device: `{outletCode}-{deviceCode}-{dailySeq}`,
 * e.g. `KL1-T2-0042`. The count restarts each local day. One atomic statement,
 * so two checkouts can never get the same number.
 */
export async function nextReceiptNumber(
  db: SqliteDatabase,
  { outletCode, deviceId, localDate }: { outletCode: string; deviceId: string; localDate: string },
): Promise<string> {
  const [row] = await db
    .update(devices)
    .set({
      receiptSeq: sql`CASE WHEN ${devices.receiptDate} = ${localDate} THEN ${devices.receiptSeq} + 1 ELSE 1 END`,
      receiptDate: localDate,
    })
    .where(eq(devices.id, deviceId))
    .returning({ code: devices.code, seq: devices.receiptSeq });
  if (!row) throw new Error(`Device ${deviceId} not found`);
  return `${outletCode}-${row.code}-${String(row.seq).padStart(4, "0")}`;
}

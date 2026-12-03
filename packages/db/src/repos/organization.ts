import type { BusinessProfile } from "@openkedai/core";
import { eq, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { organizations, outlets } from "../schema";
import { now } from "./scope";

/**
 * The legal entity above the outlet (ADR 0033). It holds the business profile; the outlet keeps
 * a copy of it for releases from before the organization, which read it there.
 */
export type Organization = typeof organizations.$inferSelect;
type OutletRow = typeof outlets.$inferSelect;

export async function getOrganization(
  db: SqliteDatabase,
  id: string,
): Promise<Organization | undefined> {
  const [row] = await db.select().from(organizations).where(eq(organizations.id, id)).limit(1);
  return row;
}

/**
 * The tenant's first organization, created if it doesn't exist yet. It takes the tenant's id, so
 * every device and the hub that create it (when migrating, setting up or moving a shop to a hub)
 * make the same row. `businessProfile` is used only when it is created. Returns its id.
 */
export async function ensureOrganization(
  db: SqliteDatabase,
  tenantId: string,
  businessProfile: BusinessProfile | null = null,
): Promise<string> {
  await db
    .insert(organizations)
    .values({ id: tenantId, tenantId, businessProfile, updatedAt: now() })
    .onConflictDoNothing();
  return tenantId;
}

/** The organization that owns an outlet, if it has one. */
export async function organizationOf(
  db: SqliteDatabase,
  outlet: Pick<OutletRow, "organizationId">,
): Promise<Organization | undefined> {
  return outlet.organizationId ? getOrganization(db, outlet.organizationId) : undefined;
}

/**
 * An outlet with its organization's business profile in `businessProfile`: what an e-invoice
 * names as the supplier. An outlet without an organization keeps its own copy.
 */
export async function getOutletWithProfile(
  db: SqliteDatabase,
  outletId: string,
): Promise<OutletRow | undefined> {
  const [outlet] = await db.select().from(outlets).where(eq(outlets.id, outletId)).limit(1);
  if (!outlet) return undefined;
  const organization = await organizationOf(db, outlet);
  return organization ? { ...outlet, businessProfile: organization.businessProfile } : outlet;
}

/**
 * An outlet row from the other side of a sync, with its organization settled (ADR 0033), before
 * it is stored:
 * - on the hub, the hub's: a device never changes which organization owns an outlet nor its
 *   profile, so the stored link stays (the tenant's first organization for a new outlet), and the
 *   outlet's copy of the profile is the organization's, whatever an older device sent;
 * - on a device, the hub's link. A hub from before ADR 0033 sends none, and keeps the profile on
 *   the outlet: the stored link stays, and the outlet's profile is copied to the organization.
 */
export async function settleOutletRow(
  db: SqliteDatabase,
  row: OutletRow,
  mode: "hub" | "device",
): Promise<OutletRow> {
  if (mode === "device" && row.organizationId) return row;
  const [stored] = await db
    .select({ organizationId: outlets.organizationId })
    .from(outlets)
    .where(eq(outlets.id, row.id))
    .limit(1);
  const organizationId =
    stored?.organizationId ?? (await ensureOrganization(db, row.tenantId, row.businessProfile));
  if (mode === "device") {
    await db
      .update(organizations)
      .set({ businessProfile: row.businessProfile })
      .where(eq(organizations.id, organizationId));
    return { ...row, organizationId };
  }
  const organization = await getOrganization(db, organizationId);
  return {
    ...row,
    organizationId,
    businessProfile: organization ? organization.businessProfile : row.businessProfile,
  };
}

/**
 * Saves the business profile of the organization that owns an outlet, and copies it to every
 * outlet of that organization for older releases. Both rows get a new version, so they sync.
 */
export async function saveBusinessProfile(
  db: SqliteDatabase,
  outletId: string,
  businessProfile: BusinessProfile,
): Promise<Organization> {
  const [outlet] = await db.select().from(outlets).where(eq(outlets.id, outletId)).limit(1);
  if (!outlet) throw new Error(`Outlet ${outletId} not found`);
  const organizationId = outlet.organizationId ?? (await ensureOrganization(db, outlet.tenantId));
  const at = now();
  const [organization] = await db
    .update(organizations)
    .set({ businessProfile, version: sql`${organizations.version} + 1`, updatedAt: at })
    .where(eq(organizations.id, organizationId))
    .returning();
  if (!organization) throw new Error(`Organization ${organizationId} not found`);
  if (outlet.organizationId === null) {
    await db.update(outlets).set({ organizationId }).where(eq(outlets.id, outletId));
  }
  await db
    .update(outlets)
    .set({ businessProfile, version: sql`${outlets.version} + 1`, updatedAt: at })
    .where(eq(outlets.organizationId, organizationId));
  return organization;
}

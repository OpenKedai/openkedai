import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { type StaffRole, staff } from "../schema";
import { hashPin, verifyPin } from "./pin";
import { newId, now, type Scope } from "./scope";

export type StaffMember = Omit<typeof staff.$inferSelect, "pinHash" | "pinSalt" | "pinIterations">;

const publicColumns = {
  id: staff.id,
  tenantId: staff.tenantId,
  outletId: staff.outletId,
  name: staff.name,
  role: staff.role,
  version: staff.version,
  updatedAt: staff.updatedAt,
  archivedAt: staff.archivedAt,
};

export async function listStaff(db: SqliteDatabase, scope: Scope): Promise<StaffMember[]> {
  return db
    .select(publicColumns)
    .from(staff)
    .where(and(inScope(scope), isNull(staff.archivedAt)))
    .orderBy(asc(staff.name));
}

/** Finds the active staff member with this PIN, if any. */
export async function findStaffByPin(
  db: SqliteDatabase,
  scope: Scope,
  pin: string,
): Promise<StaffMember | undefined> {
  const rows = await db
    .select()
    .from(staff)
    .where(and(inScope(scope), isNull(staff.archivedAt)));
  const match = rows.find((row) => verifyPin(pin, row));
  if (!match) return undefined;
  const { pinHash: _, pinSalt: __, pinIterations: ___, ...member } = match;
  return member;
}

export async function createStaff(
  db: SqliteDatabase,
  scope: Scope,
  input: { name: string; role: StaffRole; pin: string },
): Promise<StaffMember> {
  await assertPinUnused(db, scope, input.pin);
  const [row] = await db
    .insert(staff)
    .values({
      id: newId(),
      ...scope,
      name: input.name,
      role: input.role,
      ...hashPin(input.pin),
      updatedAt: now(),
    })
    .returning(publicColumns);
  return row as StaffMember;
}

export async function updateStaff(
  db: SqliteDatabase,
  scope: Scope,
  id: string,
  changes: { name?: string; role?: StaffRole; pin?: string; archived?: boolean },
): Promise<StaffMember> {
  if (changes.pin !== undefined) await assertPinUnused(db, scope, changes.pin, id);
  const [row] = await db
    .update(staff)
    .set({
      ...(changes.name !== undefined && { name: changes.name }),
      ...(changes.role !== undefined && { role: changes.role }),
      ...(changes.pin !== undefined && hashPin(changes.pin)),
      ...(changes.archived !== undefined && { archivedAt: changes.archived ? now() : null }),
      version: sql`${staff.version} + 1`,
      updatedAt: now(),
    })
    .where(and(inScope(scope), eq(staff.id, id)))
    .returning(publicColumns);
  if (!row) throw new Error(`Staff member ${id} not found`);
  return row;
}

/** PINs identify staff at login, so no two active staff may share one. */
async function assertPinUnused(db: SqliteDatabase, scope: Scope, pin: string, exceptId?: string) {
  const holder = await findStaffByPin(db, scope, pin);
  if (holder && holder.id !== exceptId) throw new Error("That PIN is already in use");
}

function inScope(scope: Scope) {
  return and(eq(staff.tenantId, scope.tenantId), eq(staff.outletId, scope.outletId));
}

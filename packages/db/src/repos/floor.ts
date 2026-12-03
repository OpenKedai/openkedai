import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { areas, diningTables } from "../schema";
import { newId, now, type Scope } from "./scope";

export type Area = typeof areas.$inferSelect;
export type DiningTable = typeof diningTables.$inferSelect;

/** The floor plan (ADR 0025): areas and the tables in them, sorted, archived ones left out. */
export type Floor = { areas: Area[]; tables: DiningTable[] };

export async function loadFloor(db: SqliteDatabase, scope: Scope): Promise<Floor> {
  const [areaRows, tableRows] = await Promise.all([
    db
      .select()
      .from(areas)
      .where(active(areas, scope))
      .orderBy(asc(areas.sortOrder), asc(areas.name)),
    db
      .select()
      .from(diningTables)
      .where(active(diningTables, scope))
      .orderBy(asc(diningTables.sortOrder), asc(diningTables.name)),
  ]);
  return { areas: areaRows, tables: tableRows };
}

export type AreaInput = { id?: string; name: string; sortOrder?: number };

export async function saveArea(
  db: SqliteDatabase,
  scope: Scope,
  input: AreaInput,
): Promise<string> {
  const id = input.id ?? newId();
  const values = { name: input.name, sortOrder: input.sortOrder ?? 0, archivedAt: null };
  await db
    .insert(areas)
    .values({ id, ...scope, ...values, updatedAt: now() })
    .onConflictDoUpdate({ target: areas.id, set: { ...values, ...bump(areas) } });
  return id;
}

export type TableInput = {
  id?: string;
  areaId: string | null;
  name: string;
  seats?: number;
  sortOrder?: number;
};

/** Two tables can't share a name in one outlet: staff pick tables by name. */
export class TableNameTakenError extends Error {
  constructor(name: string) {
    super(`There is already a table called ${name}`);
    this.name = "TableNameTakenError";
  }
}

export async function saveTable(
  db: SqliteDatabase,
  scope: Scope,
  input: TableInput,
): Promise<string> {
  const seats = input.seats ?? 4;
  if (!Number.isInteger(seats) || seats < 1 || seats > 99) {
    throw new RangeError("A table has 1 to 99 seats");
  }
  const id = input.id ?? newId();
  const [taken] = await db
    .select({ id: diningTables.id })
    .from(diningTables)
    .where(
      and(
        active(diningTables, scope),
        ne(diningTables.id, id),
        sql`lower(${diningTables.name}) = lower(${input.name})`,
      ),
    )
    .limit(1);
  if (taken) throw new TableNameTakenError(input.name);
  const values = {
    areaId: input.areaId,
    name: input.name,
    seats,
    sortOrder: input.sortOrder ?? 0,
    archivedAt: null,
  };
  await db
    .insert(diningTables)
    .values({ id, ...scope, ...values, updatedAt: now() })
    .onConflictDoUpdate({ target: diningTables.id, set: { ...values, ...bump(diningTables) } });
  return id;
}

/** How many active tables an area has; an area is archived only once it has none. */
export async function tablesInArea(db: SqliteDatabase, scope: Scope, areaId: string) {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(diningTables)
    .where(and(active(diningTables, scope), eq(diningTables.areaId, areaId)));
  return row?.count ?? 0;
}

function bump(table: typeof areas | typeof diningTables) {
  return { version: sql`${table.version} + 1`, updatedAt: now() };
}

function active(table: typeof areas | typeof diningTables, scope: Scope) {
  return and(
    eq(table.tenantId, scope.tenantId),
    eq(table.outletId, scope.outletId),
    isNull(table.archivedAt),
  );
}

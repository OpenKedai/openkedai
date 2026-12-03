import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { decodeTime } from "ulid";
import type { SqliteDatabase } from "../event-store/drizzle";
import { kitchenStations } from "../schema";
import { newId, now, type Scope } from "./scope";

export type KitchenStation = typeof kitchenStations.$inferSelect;

/** A shop's kitchen display stations (ADR 0026), sorted, archived ones left out. */
export async function loadStations(db: SqliteDatabase, scope: Scope): Promise<KitchenStation[]> {
  return db
    .select()
    .from(kitchenStations)
    .where(active(scope))
    .orderBy(asc(kitchenStations.sortOrder), asc(kitchenStations.name));
}

/**
 * When a station was added, from its id (a ULID): a screen leaves out tickets sent before
 * then, so a shop adding stations mid-day doesn't see the morning's orders to cook. Undefined
 * for an id that isn't a ULID.
 */
export function stationCreatedAt(station: Pick<KitchenStation, "id">): Date | undefined {
  try {
    return new Date(decodeTime(station.id));
  } catch {
    return undefined;
  }
}

export type StationInput = {
  id?: string;
  name: string;
  categoryIds: string[];
  warnMinutes?: number;
  lateMinutes?: number;
  clearWhenPaid?: boolean;
  sortOrder?: number;
};

/** Two stations can't share a name in one outlet: a screen is set to a station by name. */
export class StationNameTakenError extends Error {
  constructor(name: string) {
    super(`There is already a station called ${name}`);
    this.name = "StationNameTakenError";
  }
}

export async function saveStation(
  db: SqliteDatabase,
  scope: Scope,
  input: StationInput,
): Promise<string> {
  const warnMinutes = input.warnMinutes ?? 10;
  const lateMinutes = input.lateMinutes ?? 20;
  const minutes = (value: number) => Number.isInteger(value) && value >= 1 && value <= 240;
  if (!minutes(warnMinutes) || !minutes(lateMinutes) || lateMinutes <= warnMinutes) {
    throw new RangeError("A ticket turns amber, then red, between 1 and 240 minutes");
  }
  const id = input.id ?? newId();
  const [taken] = await db
    .select({ id: kitchenStations.id })
    .from(kitchenStations)
    .where(
      and(
        active(scope),
        ne(kitchenStations.id, id),
        sql`lower(${kitchenStations.name}) = lower(${input.name})`,
      ),
    )
    .limit(1);
  if (taken) throw new StationNameTakenError(input.name);
  const values = {
    name: input.name,
    categoryIds: [...new Set(input.categoryIds)],
    warnMinutes,
    lateMinutes,
    clearWhenPaid: input.clearWhenPaid ?? false,
    sortOrder: input.sortOrder ?? 0,
    archivedAt: null,
  };
  await db
    .insert(kitchenStations)
    .values({ id, ...scope, ...values, updatedAt: now() })
    .onConflictDoUpdate({
      target: kitchenStations.id,
      set: { ...values, version: sql`${kitchenStations.version} + 1`, updatedAt: now() },
    });
  return id;
}

function active(scope: Scope) {
  return and(
    eq(kitchenStations.tenantId, scope.tenantId),
    eq(kitchenStations.outletId, scope.outletId),
    isNull(kitchenStations.archivedAt),
  );
}

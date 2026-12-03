import { and, asc, eq, gte, inArray } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import {
  type GuestCodes,
  type GuestRequestLine,
  type GuestRequestStatus,
  guestRequests,
  guestSettings,
  type PartySource,
  parties,
} from "../schema";
import { newId, now, type Scope } from "./scope";

/** QR table ordering's rows (ADR 0028), kept by the hub. */

export type GuestSettings = {
  enabled: boolean;
  paused: boolean;
  autoAccept: boolean;
  openTablesOnly: boolean;
  showBill: boolean;
  codes: GuestCodes;
};

export const DEFAULT_GUEST_SETTINGS: GuestSettings = {
  enabled: false,
  paused: false,
  autoAccept: false,
  openTablesOnly: false,
  showBill: false,
  codes: "table",
};

export async function loadGuestSettings(db: SqliteDatabase, scope: Scope): Promise<GuestSettings> {
  const [row] = await db
    .select()
    .from(guestSettings)
    .where(
      and(eq(guestSettings.tenantId, scope.tenantId), eq(guestSettings.outletId, scope.outletId)),
    );
  if (!row) return { ...DEFAULT_GUEST_SETTINGS };
  const { enabled, paused, autoAccept, openTablesOnly, showBill, codes } = row;
  return { enabled, paused, autoAccept, openTablesOnly, showBill, codes };
}

export async function saveGuestSettings(
  db: SqliteDatabase,
  scope: Scope,
  changes: Partial<GuestSettings>,
): Promise<GuestSettings> {
  const next = { ...(await loadGuestSettings(db, scope)), ...changes };
  await db
    .insert(guestSettings)
    .values({ ...scope, ...next, updatedAt: now() })
    .onConflictDoUpdate({
      target: [guestSettings.tenantId, guestSettings.outletId],
      set: { ...next, updatedAt: now() },
    });
  return next;
}

export type Party = typeof parties.$inferSelect;
export type GuestRequest = typeof guestRequests.$inferSelect;

/** The parties seated at a table (normally one), oldest first. */
export async function seatedParties(
  db: SqliteDatabase,
  scope: Scope,
  tableId: string,
): Promise<Party[]> {
  return db
    .select()
    .from(parties)
    .where(
      and(
        eq(parties.tenantId, scope.tenantId),
        eq(parties.outletId, scope.outletId),
        eq(parties.tableId, tableId),
        eq(parties.status, "seated"),
      ),
    )
    .orderBy(asc(parties.openedAt), asc(parties.id));
}

export async function getParty(db: SqliteDatabase, id: string): Promise<Party | undefined> {
  const [row] = await db.select().from(parties).where(eq(parties.id, id));
  return row;
}

export async function seatParty(
  db: SqliteDatabase,
  scope: Scope,
  input: {
    tableId: string;
    source: PartySource;
    orderIds: string[];
    otherOrderIds?: string[];
    at: string;
  },
): Promise<Party> {
  const party: Party = {
    id: newId(),
    ...scope,
    tableId: input.tableId,
    status: "seated",
    source: input.source,
    orderIds: input.orderIds,
    otherOrderIds: input.otherOrderIds ?? [],
    openedAt: input.at,
    lastActivityAt: input.at,
    closedAt: null,
  };
  await db.insert(parties).values(party);
  return party;
}

export async function updateParty(
  db: SqliteDatabase,
  id: string,
  changes: Partial<Pick<Party, "status" | "orderIds" | "lastActivityAt" | "closedAt">>,
): Promise<void> {
  await db.update(parties).set(changes).where(eq(parties.id, id));
}

export async function getGuestRequest(
  db: SqliteDatabase,
  id: string,
): Promise<GuestRequest | undefined> {
  const [row] = await db.select().from(guestRequests).where(eq(guestRequests.id, id));
  return row;
}

export async function addGuestRequest(
  db: SqliteDatabase,
  scope: Scope,
  input: { partyId: string; tableId: string; lines: GuestRequestLine[]; total: number; at: string },
): Promise<GuestRequest> {
  const request: GuestRequest = {
    id: newId(),
    ...scope,
    partyId: input.partyId,
    tableId: input.tableId,
    status: "waiting",
    lines: input.lines,
    total: input.total,
    createdAt: input.at,
    decidedAt: null,
    decidedBy: null,
    orderId: null,
    lineIds: null,
    auto: false,
  };
  await db.insert(guestRequests).values(request);
  return request;
}

export async function updateGuestRequest(
  db: SqliteDatabase,
  id: string,
  changes: Partial<
    Pick<GuestRequest, "status" | "decidedAt" | "decidedBy" | "orderId" | "lineIds" | "auto">
  >,
): Promise<void> {
  await db.update(guestRequests).set(changes).where(eq(guestRequests.id, id));
}

/** A party's requests, oldest first. */
export async function partyRequests(
  db: SqliteDatabase,
  scope: Scope,
  partyIds: readonly string[],
): Promise<GuestRequest[]> {
  if (partyIds.length === 0) return [];
  return db
    .select()
    .from(guestRequests)
    .where(
      and(
        eq(guestRequests.tenantId, scope.tenantId),
        inArray(guestRequests.partyId, [...partyIds]),
      ),
    )
    .orderBy(asc(guestRequests.createdAt), asc(guestRequests.id));
}

/** Requests in some states, oldest first; with `since`, only those made since then. */
export async function guestRequestsIn(
  db: SqliteDatabase,
  scope: Scope,
  statuses: readonly GuestRequestStatus[],
  since?: string,
): Promise<GuestRequest[]> {
  return db
    .select()
    .from(guestRequests)
    .where(
      and(
        eq(guestRequests.tenantId, scope.tenantId),
        eq(guestRequests.outletId, scope.outletId),
        inArray(guestRequests.status, [...statuses]),
        since === undefined ? undefined : gte(guestRequests.createdAt, since),
      ),
    )
    .orderBy(asc(guestRequests.createdAt), asc(guestRequests.id));
}

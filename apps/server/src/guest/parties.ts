import { isOnTable, type Order } from "@openkedai/core";
import {
  type DiningTable,
  type GuestRequest,
  getParty,
  guestRequestsIn,
  type Party,
  partyRequests,
  seatedParties,
  seatParty,
  updateGuestRequest,
  updateParty,
} from "@openkedai/db";
import type { Tenant } from "../tenants";
import { type Guest, loadOrder, openOrders, scopeOf } from "./context";

/** A request staff haven't answered in this long expires, and the guest is told. */
export const REQUEST_EXPIRY_MS = 20 * 60_000;
/** A party that never got an order ends after this long without a request… */
const IDLE_QR_MS = 30 * 60_000;
/** …or, when staff printed its code, after this long. */
const IDLE_SEATED_MS = 3 * 3_600_000;

/**
 * Parties (ADR 0028): one group's visit to a table. A party ends once all its orders are paid or
 * cancelled, so the next group at the table sees nothing of it; one that never ordered ends
 * after a while. Ending it expires its waiting requests and its printed code.
 */
export async function refreshParty(
  guest: Guest,
  tenant: Tenant,
  party: Party,
): Promise<Party | undefined> {
  if (party.status !== "seated") return undefined;
  const now = guest.now();
  let over: boolean;
  if (party.orderIds.length > 0) {
    const orders = await Promise.all(party.orderIds.map((id) => loadOrder(tenant, id)));
    over = orders.every((order) => order?.status !== "open");
  } else {
    const waiting = (await partyRequests(tenant.db, scopeOf(tenant), [party.id])).filter(
      (request) => request.status === "waiting",
    );
    const idle = party.source === "staff" ? IDLE_SEATED_MS : IDLE_QR_MS;
    over = waiting.length === 0 && now.getTime() - Date.parse(party.lastActivityAt) > idle;
  }
  if (!over) return party;
  await closeParty(guest, tenant, party);
  return undefined;
}

export async function closeParty(guest: Guest, tenant: Tenant, party: Party): Promise<void> {
  const at = guest.now().toISOString();
  await updateParty(tenant.db, party.id, { status: "closed", closedAt: at });
  for (const request of await partyRequests(tenant.db, scopeOf(tenant), [party.id])) {
    if (request.status === "waiting") {
      await updateGuestRequest(tenant.db, request.id, { status: "expired", decidedAt: at });
    }
  }
  guest.tokens.endSitting(tenant.id, party.id, guest.now());
}

/** The party seated at a table now, if any (the newest, should there be two). */
export async function currentParty(
  guest: Guest,
  tenant: Tenant,
  tableId: string,
): Promise<Party | undefined> {
  let current: Party | undefined;
  for (const party of await seatedParties(tenant.db, scopeOf(tenant), tableId)) {
    current = (await refreshParty(guest, tenant, party)) ?? current;
  }
  return current;
}

/** The party a sitting code belongs to, while it is still at its table. */
export async function sittingParty(
  guest: Guest,
  tenant: Tenant,
  partyId: string,
): Promise<Party | undefined> {
  const party = await getParty(tenant.db, partyId);
  return party && party.tenantId === tenant.id ? refreshParty(guest, tenant, party) : undefined;
}

/** Open orders on a table, oldest first. */
export async function tableOrders(tenant: Tenant, table: DiningTable): Promise<Order[]> {
  return (await openOrders(tenant)).filter((order) => isOnTable(order, table));
}

/**
 * The party a guest's first request at a table starts. If staff already opened an order there,
 * the party takes it: the guests sitting there are the ones ordering.
 */
export async function seatFromQr(guest: Guest, tenant: Tenant, table: DiningTable): Promise<Party> {
  const orders = await tableOrders(tenant, table);
  return seatParty(tenant.db, scopeOf(tenant), {
    tableId: table.id,
    source: "qr",
    orderIds: orders.map((order) => order.id),
    at: guest.now().toISOString(),
  });
}

/**
 * The party staff print a code for (ADR 0028). At a table with an open order, the party eating
 * there keeps going and gets a new code (the old one stops working), unless staff say these are
 * `newGuests`: then a new party starts beside it, with none of the open orders as its own. At a
 * table with none, any party left there ends and a new one starts, so nothing carries over to the
 * next guests.
 */
export async function seatFromStaff(
  guest: Guest,
  tenant: Tenant,
  table: DiningTable,
  newGuests = false,
): Promise<Party> {
  const orders = await tableOrders(tenant, table);
  if (newGuests && orders.length > 0) {
    // The group already there keeps its party, code and order: it may still be eating.
    return seatParty(tenant.db, scopeOf(tenant), {
      tableId: table.id,
      source: "staff",
      orderIds: [],
      otherOrderIds: orders.map((order) => order.id),
      at: guest.now().toISOString(),
    });
  }
  const live: Party[] = [];
  for (const party of await seatedParties(tenant.db, scopeOf(tenant), table.id)) {
    const refreshed = await refreshParty(guest, tenant, party);
    if (refreshed) live.push(refreshed);
  }
  const at = guest.now().toISOString();
  if (orders.length > 0) {
    const ids = orders.map((order) => order.id);
    // The newest party is the one being seated last: with new guests beside an older group,
    // a reprint is for them.
    const eating =
      live.findLast((party) => party.otherOrderIds.length > 0) ??
      live.find((party) => party.orderIds.some((id) => ids.includes(id))) ??
      live.at(-1);
    if (eating) {
      const theirs = ids.filter((id) => !eating.otherOrderIds.includes(id));
      const orderIds = [...new Set([...eating.orderIds, ...theirs])];
      await updateParty(tenant.db, eating.id, { orderIds, lastActivityAt: at });
      return { ...eating, orderIds, lastActivityAt: at };
    }
  } else {
    for (const party of live) await closeParty(guest, tenant, party);
  }
  return seatParty(tenant.db, scopeOf(tenant), {
    tableId: table.id,
    source: "staff",
    orderIds: orders.map((order) => order.id),
    at,
  });
}

/** Expires requests nobody answered in time. Returns whether any changed. */
export async function expireRequests(guest: Guest, tenant: Tenant): Promise<boolean> {
  const cutoff = guest.now().getTime() - REQUEST_EXPIRY_MS;
  const stale = (await guestRequestsIn(tenant.db, scopeOf(tenant), ["waiting"])).filter(
    (request: GuestRequest) => Date.parse(request.createdAt) < cutoff,
  );
  for (const request of stale) {
    await updateGuestRequest(tenant.db, request.id, {
      status: "expired",
      decidedAt: guest.now().toISOString(),
    });
  }
  return stale.length > 0;
}

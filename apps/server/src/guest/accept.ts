import { type Event, sen } from "@openkedai/core";
import {
  type GuestRequest,
  getGuestRequest,
  getOutlet,
  getParty,
  loadFloor,
  newId,
  orderOpenedPayload,
  schema,
  taxSnapshotFor,
  toOrderModifiers,
  updateGuestRequest,
  updateParty,
} from "@openkedai/db";
import { createEventFactory } from "@openkedai/events";
import { eq } from "drizzle-orm";
import { lastCursor } from "../hub/routes";
import { bumpRevision } from "../hub/shops";
import { catchUpStockLater, type Tenant } from "../tenants";
import { GUEST_DEVICE_CODE, GUEST_DEVICE_ID, type Guest, scopeOf } from "./context";
import { tableOrders } from "./parties";

/** Why a request can't be accepted or rejected now. */
export type DecisionProblem =
  | "server.guest.requestNotFound"
  | "server.guest.alreadyDecided"
  | "server.guest.unavailable";

/**
 * Accepts a waiting request (ADR 0028): the hub writes the usual order events itself, all at
 * once, so two tablets can't both accept it and a crash can't leave it half done. They are
 * written by the shop's QR ordering device, under the staff member who accepted it (or that
 * device's id when accepted automatically). The items go into the party's open order, else the
 * table's (never one another group left open when staff seated this one as new guests), else a
 * new order on the table, and are sent to the kitchen.
 *
 * Call inside `guest.serially` for the shop.
 */
export async function acceptRequest(
  guest: Guest,
  tenant: Tenant,
  requestId: string,
  staffId: string,
  auto = false,
): Promise<{ request: GuestRequest; orderId: string; events: Event[] } | DecisionProblem> {
  const request = await getGuestRequest(tenant.db, requestId);
  if (!request || request.tenantId !== tenant.id) return "server.guest.requestNotFound";
  if (request.status !== "waiting") return "server.guest.alreadyDecided";
  const [outlet, floor, party] = await Promise.all([
    getOutlet(tenant.db, tenant.outletId),
    loadFloor(tenant.db, scopeOf(tenant)),
    getParty(tenant.db, request.partyId),
  ]);
  const table = floor.tables.find((candidate) => candidate.id === request.tableId);
  if (!outlet || !table || !party) return "server.guest.unavailable";
  // Archived products still have their tax code and routing; the guest saw them on the menu.
  const products = new Map(
    (
      await tenant.db.select().from(schema.products).where(eq(schema.products.tenantId, tenant.id))
    ).map((product) => [product.id, product]),
  );
  // A product that became open price (ADR 0038) or sold by weight (ADR 0039) since has no price
  // a guest could have seen.
  if (
    request.lines.some((line) => {
      const product = products.get(line.productId);
      return !product || product.openPrice || product.unit;
    })
  )
    return "server.guest.unavailable";

  await ensureGuestDevice(guest, tenant);
  const open = await tableOrders(tenant, table);
  // Never an order another group left open when staff seated this one as new guests.
  const target =
    open.find((order) => party.orderIds.includes(order.id)) ??
    open.find((order) => !party.otherOrderIds.includes(order.id));
  const orderId = target?.id ?? newId();
  let seq = await tenant.events.lastDeviceSeq(GUEST_DEVICE_ID);
  const create = createEventFactory({
    tenantId: tenant.id,
    outletId: tenant.outletId,
    deviceId: GUEST_DEVICE_ID,
    nextDeviceSeq: () => ++seq,
    now: guest.now,
  });
  const meta = { staffId, orderId };
  const events: Event[] = [];
  if (!target) {
    events.push(
      create(
        "order.opened",
        orderOpenedPayload(outlet, {
          channel: "dine_in",
          tableNumber: table.name,
          tableId: table.id,
        }),
        meta,
      ),
    );
  }
  const lineIds: string[] = [];
  const kitchen: string[] = [];
  for (const line of request.lines) {
    // biome-ignore lint/style/noNonNullAssertion: checked above
    const product = { ...products.get(line.productId)!, modifierGroupIds: [] };
    const lineId = newId();
    lineIds.push(lineId);
    if (product.sendToKitchen) kitchen.push(lineId);
    events.push(
      create(
        "order.item_added",
        {
          lineId,
          productId: product.id,
          name: line.name,
          unitPrice: sen(line.unitPrice),
          quantity: line.quantity,
          modifiers: toOrderModifiers(
            line.modifiers.map((modifier) => ({
              id: modifier.modifierId,
              name: modifier.name,
              price: modifier.price,
              per: modifier.per,
            })),
          ),
          tax: taxSnapshotFor(guest.pack, outlet, product),
          serviceCharge: product.serviceCharge,
          ...(line.note && { note: line.note }),
        },
        meta,
      ),
    );
  }
  if (kitchen.length > 0) events.push(create("order.sent_to_kitchen", { lineIds: kitchen }, meta));

  const stored = await tenant.events.append(events);
  const at = guest.now().toISOString();
  await updateGuestRequest(tenant.db, request.id, {
    status: "accepted",
    decidedAt: at,
    decidedBy: staffId,
    orderId,
    lineIds,
    auto,
  });
  await updateParty(tenant.db, party.id, {
    orderIds: party.orderIds.includes(orderId) ? party.orderIds : [...party.orderIds, orderId],
    lastActivityAt: at,
  });
  if (stored.inserted.length > 0) {
    guest.kernel.notify(tenant.id);
    guest.live.broadcast(tenant.id, { type: "events", cursor: await lastCursor(tenant) });
    catchUpStockLater(tenant);
  }
  guest.live.broadcast(tenant.id, { type: "guest" });
  return {
    request: {
      ...request,
      status: "accepted",
      decidedAt: at,
      decidedBy: staffId,
      orderId,
      lineIds,
      auto,
    },
    orderId,
    events,
  };
}

export async function rejectRequest(
  guest: Guest,
  tenant: Tenant,
  requestId: string,
  staffId: string,
): Promise<GuestRequest | DecisionProblem> {
  const request = await getGuestRequest(tenant.db, requestId);
  if (!request || request.tenantId !== tenant.id) return "server.guest.requestNotFound";
  if (request.status !== "waiting") return "server.guest.alreadyDecided";
  const changes = {
    status: "rejected" as const,
    decidedAt: guest.now().toISOString(),
    decidedBy: staffId,
  };
  await updateGuestRequest(tenant.db, request.id, changes);
  guest.live.broadcast(tenant.id, { type: "guest" });
  return { ...request, ...changes };
}

/**
 * The device QR orders are written by: a row in the shop's devices, so every device knows its
 * name ("QR ordering"), with no token of its own. Kept out of the Devices lists.
 */
export async function ensureGuestDevice(guest: Guest, tenant: Tenant): Promise<void> {
  const [existing] = await tenant.db
    .select({ id: schema.devices.id })
    .from(schema.devices)
    .where(eq(schema.devices.id, GUEST_DEVICE_ID));
  if (existing) return;
  await tenant.db
    .insert(schema.devices)
    .values({
      id: GUEST_DEVICE_ID,
      tenantId: tenant.id,
      outletId: tenant.outletId,
      code: GUEST_DEVICE_CODE,
      // A device's name is data, like the names staff give devices.
      name: "QR ordering",
      createdAt: guest.now().toISOString(),
    })
    .onConflictDoNothing();
  await bumpRevision(tenant, guest.live);
}

import {
  type Order,
  type OrderEvent,
  replayOrder,
  type StationTicket,
  stationTickets,
} from "@openkedai/core";
import { loadStations, schema, stationCreatedAt } from "@openkedai/db";
import type { KitchenFeed, KitchenStationInfo, KitchenTicket } from "@openkedai/sync";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { fail } from "../messages";
import type { Tenant, TenantSpace } from "../tenants";
import { requireDevice } from "./auth";
import type { HubRegistry } from "./registry";

/** How far back a kitchen display looks: a long day's service. */
export const KITCHEN_HOURS = 12;
/** A station shows tickets sent up to this long before it was added. */
export const STATION_MARGIN_MINUTES = 10;
/** How many finished tickets a screen can recall. */
export const DONE_TICKETS = 20;

/**
 * `GET /api/kitchen` (ADR 0026): a kitchen display's tickets, worked out from the
 * shop's events on each request, so every screen agrees and a reload loses nothing.
 */
export function registerKitchenFeed(
  app: FastifyInstance,
  options: { registry: HubRegistry; tenants: TenantSpace; now?: () => Date },
): void {
  const now = options.now ?? (() => new Date());
  app.get<{ Querystring: { station?: string } }>("/api/kitchen", async (request, reply) => {
    const device = await requireDevice(request, reply, options.registry);
    if (!device) return reply;
    const tenant = await options.tenants.get(device.tenantId);
    if (!tenant) return reply.code(404).send(fail("server.device.shopNotHere"));
    return kitchenFeed(tenant, request.query.station, now());
  });
}

export async function kitchenFeed(
  tenant: Tenant,
  stationId: string | undefined,
  now: Date,
): Promise<KitchenFeed> {
  const scope = { tenantId: tenant.id, outletId: tenant.outletId };
  const [outlet] = await tenant.db
    .select()
    .from(schema.outlets)
    .where(eq(schema.outlets.id, tenant.outletId));
  const rows = await loadStations(tenant.db, scope);
  const stations: KitchenStationInfo[] = rows.map(
    ({ id, name, categoryIds, warnMinutes, lateMinutes }) => ({
      id,
      name,
      categoryIds,
      warnMinutes,
      lateMinutes,
    }),
  );
  const station = stations.find((candidate) => candidate.id === stationId) ?? null;
  const feed: KitchenFeed = {
    shopName: outlet?.name ?? "",
    language: outlet?.kitchenLanguage ?? outlet?.receiptLanguage ?? "en",
    stations,
    station,
    tickets: [],
    done: [],
    now: now.toISOString(),
  };
  const row = rows.find((candidate) => candidate.id === station?.id);
  if (!station || !row) return feed;

  // A station shows nothing sent well before it was added (a shop setting up stations mid-day).
  // The margin allows for a device's clock behind the hub's, and seconds-only event times.
  const added = stationCreatedAt(row)?.getTime();
  const since = Math.max(
    now.getTime() - KITCHEN_HOURS * 3_600_000,
    added === undefined ? 0 : added - STATION_MARGIN_MINUTES * 60_000,
  );
  // Event times carry the device's offset and the store compares them as text: ask from 14
  // hours earlier (the largest offset), then keep only tickets sent since, by the clock.
  const widened = new Date(since - 14 * 3_600_000).toISOString();
  const orders = await loadOrders(tenant, await tenant.events.kitchenOrderIds(widened));
  // Archived products still have a category: their lines are on tickets already sent.
  const products = await tenant.db
    .select({ id: schema.products.id, categoryId: schema.products.categoryId })
    .from(schema.products)
    .where(eq(schema.products.tenantId, tenant.id));
  const categories = new Map(products.map((product) => [product.id, product.categoryId]));
  const tickets = stationTickets(
    [...orders.values()],
    { stationId: station.id, categoryIds: station.categoryIds, clearWhenPaid: row.clearWhenPaid },
    (productId) => categories.get(productId) ?? undefined,
  ).filter((ticket) => Date.parse(ticket.sentAt) >= since);

  const staff = await tenant.db
    .select({ id: schema.staff.id, name: schema.staff.name })
    .from(schema.staff)
    .where(eq(schema.staff.tenantId, tenant.id));
  // A device's name where a device wrote the send: QR orders accepted on their own (ADR 0028).
  const devices = await tenant.db
    .select({ id: schema.devices.id, name: schema.devices.name })
    .from(schema.devices);
  const names = new Map([...devices, ...staff].map((member) => [member.id, member.name]));
  const named = (ticket: StationTicket): KitchenTicket => {
    const from = ticket.movedFrom === undefined ? undefined : orders.get(ticket.movedFrom);
    return {
      ...ticket,
      sentByName: names.get(ticket.sentBy) ?? "",
      ...(from && {
        movedFromPlace: {
          channel: from.channel,
          ...(from.tableNumber && { tableNumber: from.tableNumber }),
        },
      }),
    };
  };
  // Done: bumped, or cleared without a bump (nothing left to cook, or paid).
  const doneAt = (ticket: StationTicket) => ticket.bumped?.at ?? ticket.cleared?.at;
  feed.tickets = tickets.filter((ticket) => doneAt(ticket) === undefined).map(named);
  feed.done = tickets
    .filter((ticket) => doneAt(ticket) !== undefined)
    .sort((a, b) => Date.parse(doneAt(b) ?? "") - Date.parse(doneAt(a) ?? ""))
    .slice(0, DONE_TICKETS)
    .map(named);
  return feed;
}

/** The orders, and those their moved items came from, by id. */
async function loadOrders(tenant: Tenant, ids: readonly string[]): Promise<Map<string, Order>> {
  const orders = new Map<string, Order>();
  const load = async (id: string) => {
    if (orders.has(id)) return;
    const order = replayOrder((await tenant.events.forOrder(id)) as OrderEvent[]);
    if (order) orders.set(id, order);
  };
  for (const id of ids) await load(id);
  for (const order of [...orders.values()]) {
    for (const line of order.lines) if (line.movedFrom) await load(line.movedFrom.orderId);
  }
  return orders;
}

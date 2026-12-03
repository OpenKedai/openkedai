import {
  type Event,
  type Order,
  type OrderEvent,
  type Period,
  replayOrder,
  replayShift,
  type SalesReport,
  type ShiftEvent,
  type ShiftReport,
  salesReport,
  shiftReport,
} from "@openkedai/core";
import { schema } from "@openkedai/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Tenant } from "../tenants";

/** Longest period a report or export covers. */
export const MAX_PERIOD_DAYS = 366;

/** Orders with a close, payment or refund in the period (device-local dates). */
export async function ordersIn(tenant: Tenant, period: Period): Promise<Order[]> {
  const rows = await tenant.db
    .selectDistinct({ orderId: schema.events.orderId })
    .from(schema.events)
    .where(
      and(
        inArray(schema.events.type, ["order.closed", "order.payment_recorded", "order.refunded"]),
        sql`substr(${schema.events.occurredAt}, 1, 10) BETWEEN ${period.from} AND ${period.to}`,
      ),
    );
  const orders: Order[] = [];
  for (const { orderId } of rows) {
    if (!orderId) continue;
    const order = replayOrder((await tenant.events.forOrder(orderId)) as OrderEvent[]);
    if (order) orders.push(order);
  }
  return orders;
}

export async function salesReportFor(tenant: Tenant, period: Period): Promise<SalesReport> {
  return salesReport(await ordersIn(tenant, period), period);
}

/** Every device's shifts, newest first. */
export async function recentShiftIds(tenant: Tenant, limit: number): Promise<string[]> {
  const rows = await tenant.db
    .select({ shiftId: schema.events.shiftId })
    .from(schema.events)
    .where(eq(schema.events.type, "shift.opened"))
    .orderBy(desc(schema.events.occurredAt))
    .limit(limit);
  return rows.flatMap((row) => (row.shiftId ? [row.shiftId] : []));
}

/** A shift's report as its device would print it: X while open, Z once closed. */
export async function shiftReportFor(
  tenant: Tenant,
  shiftId: string,
): Promise<ShiftReport | undefined> {
  const events = await tenant.events.forShift(shiftId);
  const shift = replayShift(events.filter(isShiftEvent));
  if (!shift) return undefined;
  const orderIds = [...new Set(events.flatMap((event) => event.orderId ?? []))];
  const orders: Order[] = [];
  for (const orderId of orderIds) {
    const order = replayOrder((await tenant.events.forOrder(orderId)) as OrderEvent[]);
    if (order) orders.push(order);
  }
  return shiftReport(shift, orders);
}

/** Names of every staff member and device, including those removed, for reports. */
export async function namesOf(tenant: Tenant) {
  const [staff, devices] = await Promise.all([
    tenant.db.select({ id: schema.staff.id, name: schema.staff.name }).from(schema.staff),
    tenant.db.select({ id: schema.devices.id, name: schema.devices.name }).from(schema.devices),
  ]);
  return {
    staff: Object.fromEntries(staff.map((row) => [row.id, row.name])),
    devices: Object.fromEntries(devices.map((row) => [row.id, row.name])),
  };
}

function isShiftEvent(event: Event): event is ShiftEvent {
  return event.type.startsWith("shift.");
}

/** A period from query parameters, or a reason it can't be used. */
export function periodOf(query: { from?: unknown; to?: unknown }): Period | string {
  const date = /^\d{4}-\d{2}-\d{2}$/;
  const { from, to } = query;
  if (typeof from !== "string" || typeof to !== "string" || !date.test(from) || !date.test(to)) {
    return "Give from and to as dates, YYYY-MM-DD";
  }
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (!(days >= 0)) return "The period ends before it starts";
  if (days >= MAX_PERIOD_DAYS) return `A period is at most ${MAX_PERIOD_DAYS} days`;
  return { from, to };
}

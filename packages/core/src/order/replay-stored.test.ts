/**
 * Events stored by released and earlier builds must replay to exactly the totals they had when
 * they were stored (ADR 0030, ADR 0039). The logs were recorded with each checkout's own POS
 * services by `scripts/compat/record-log.ts`: `v0.1.0-rc.2` (every event at schemaVersion 1)
 * and main at 4e5f6d7, the build before weighed quantities (no `unit` anywhere). The snapshot
 * was taken before `lineAmount` learned about units, and must never be updated to make a change
 * pass.
 */
import { describe, expect, it } from "vitest";
import type { AnyEvent, OrderEvent } from "../events";
import { subtract, sum } from "../money";
import { buildReceipt } from "../receipt";
import { salesReport } from "../report";
import { salesByStaff } from "../staff";
import { orderBill } from "./bill";
import mainLog from "./fixtures/stored-main-4e5f6d7.json";
import rc2Log from "./fixtures/stored-v0.1.0-rc.2.json";
import { orderParts } from "./parts";
import { refundTotal } from "./refund";
import { replayOrder } from "./replay";
import type { Order } from "./types";

const outlet = {
  name: "Kedai Rekod",
  address: "",
  phone: "",
  receiptHeader: "",
  receiptFooter: "",
  taxRegistrationNumber: "W10-1808-32000123",
};

function ordersOf(log: readonly unknown[]): Order[] {
  const byOrder = new Map<string, OrderEvent[]>();
  for (const event of log as AnyEvent[]) {
    if (!event.type.startsWith("order.")) continue;
    const orderEvent = event as OrderEvent;
    byOrder.set(orderEvent.orderId, [...(byOrder.get(orderEvent.orderId) ?? []), orderEvent]);
  }
  return [...byOrder.values()].map((events) => {
    const order = replayOrder(events);
    if (!order) throw new Error("an order without its opening event");
    return order;
  });
}

/** Every figure a stored order's money shows anywhere: bill, parts, receipts, refunds. */
function figures(order: Order) {
  const bill = orderBill(order);
  const staff = new Map([[order.opened.by, "Aminah"]]);
  const receipt = buildReceipt(order, outlet, staff);
  return {
    channel: order.channel,
    status: order.status,
    conflicts: order.conflicts.length,
    bill: {
      itemsTotal: bill.itemsTotal,
      discountTotal: bill.discountTotal,
      subtotal: bill.subtotal,
      serviceCharge: bill.serviceCharge,
      taxes: bill.taxes,
      total: bill.total,
      lines: bill.lines.map((line) => [line.amount, line.discount, line.net, line.serviceCharge]),
    },
    parts: orderParts(order).map((part) => ({
      total: part.total,
      serviceCharge: part.serviceCharge,
      discountTotal: part.discountTotal,
      taxes: part.taxes,
      rounding: part.rounding,
      balance: part.balance,
    })),
    receipt: receipt.lines.map((line) => [line.name, line.quantity, line.amount, line.discount]),
    payments: order.payments.map((payment) => [payment.amount, payment.rounding]),
    refunds: order.refunds.map((refund) => [
      refund.amount,
      refund.rounding,
      refundTotal(order, refund.lines ?? []),
      refund.lines,
    ]),
  };
}

describe.each([
  ["v0.1.0-rc.2", rc2Log],
  ["main at 4e5f6d7", mainLog],
])("events stored by %s", (_, log) => {
  const orders = ordersOf(log);
  const day = (log as AnyEvent[])[0]?.occurredAt.slice(0, 10) ?? "";

  it("replay to what was paid for every order", () => {
    expect(orders).toHaveLength(32);
    for (const order of orders) {
      expect(order.status).toBe("closed");
      expect(order.conflicts).toEqual([]);
      const paid = sum(order.payments.map((payment) => subtract(payment.amount, payment.rounding)));
      expect(paid).toBe(orderBill(order).total);
    }
  });

  it("replay to the same bills, parts, receipts, refunds and reports as when stored", () => {
    expect({
      orders: orders.map(figures),
      report: salesReport(orders, { from: day, to: day }),
      staff: salesByStaff(orders, { from: day, to: day }),
    }).toMatchSnapshot();
  });
});

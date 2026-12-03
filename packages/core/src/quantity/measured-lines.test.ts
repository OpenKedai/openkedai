/** What follows a line sold by weight (ADR 0039): kitchen tickets, receipts, reports, staff sales. */
import { describe, expect, it } from "vitest";
import type { EventPayloads, OrderEvent } from "../events";
import { stationTickets } from "../kitchen";
import { sen } from "../money";
import { ev, itemPayload, open } from "../order/events.testkit";
import { refundLines, refundTotal } from "../order/refund";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { buildReceipt } from "../receipt";
import { salesReport } from "../report";
import { salesByStaff } from "../staff";

const outlet = {
  name: "Kedai Ikan",
  address: "",
  phone: "",
  receiptHeader: "",
  receiptFooter: "",
  taxRegistrationNumber: null,
};
const staff = new Map([["staff-1", "Aminah"]]);
const day = { from: "2026-10-27", to: "2026-10-27" };

function run(...events: OrderEvent[]): Order {
  const order = replayOrder(events);
  if (!order) throw new Error("not opened");
  return order;
}

/** W2: 0.850 kg ikan siakap at RM68.00/kg and 2 teh tarik, dine-in, 10% service charge, SR6. */
const fish: EventPayloads["order.item_added"] = {
  ...itemPayload("fish", 6800),
  productId: "siakap",
  name: "Ikan siakap",
  quantity: 850,
  unit: "kg",
};
const teh: EventPayloads["order.item_added"] = {
  ...itemPayload("teh", 320),
  productId: "teh",
  name: "Teh tarik",
  quantity: 2,
};
const paid = (...more: OrderEvent[]) =>
  run(
    open("e01"),
    ev("e02", "order.item_added", fish),
    ev("e03", "order.item_added", teh),
    ev("e04", "order.sent_to_kitchen", { lineIds: ["fish", "teh"] }),
    ev("e05", "order.payment_recorded", {
      paymentId: "p1",
      method: "card",
      amount: sen(7447),
      rounding: sen(0),
    }),
    ev("e06", "order.closed", { receiptNumber: "K1-T1-0001" }),
    ...more,
  );

describe("a weighed line", () => {
  it("is W2's total", () => {
    expect(buildReceipt(paid(), outlet, staff).total).toBe(7447);
  });

  it("goes to the kitchen with its unit", () => {
    const [ticket] = stationTickets([paid()], { stationId: "all", categoryIds: [] }, () => "x");
    expect(ticket?.lines.map(({ name, quantity, unit }) => ({ name, quantity, unit }))).toEqual([
      { name: "Ikan siakap", quantity: 850, unit: "kg" },
      { name: "Teh tarik", quantity: 2, unit: undefined },
    ]);
    expect(ticket?.lines[1]).not.toHaveProperty("unit");
  });

  it("prints its unit and price per unit on the receipt; pieces carry neither", () => {
    const receipt = buildReceipt(paid(), outlet, staff);
    expect(receipt.lines[0]).toMatchObject({
      name: "Ikan siakap",
      quantity: 850,
      unit: "kg",
      unitPrice: 6800,
      amount: 5780,
    });
    expect(receipt.lines[1]).not.toHaveProperty("unit");
    expect(receipt.lines[1]).not.toHaveProperty("unitPrice");
  });

  it("is one split unit on a part's receipt: the whole weight, or a share of it", () => {
    const order = run(
      open("e01"),
      ev("e02", "order.item_added", fish),
      ev("e03", "order.item_added", teh),
      ev("e04", "order.split_set", {
        split: {
          by: "items",
          parts: [
            {
              partId: "a",
              lines: [
                { lineId: "fish", units: 1, of: 1 },
                { lineId: "teh", units: 1, of: 2 },
              ],
            },
            { partId: "b", lines: [{ lineId: "teh", units: 1, of: 2 }] },
          ],
        },
      }),
    );
    const a = buildReceipt(order, outlet, staff, undefined, { partId: "a" });
    expect(a.lines[0]).toMatchObject({ quantity: 850, unit: "kg", amount: 5780 });
    expect(a.lines[0]).not.toHaveProperty("portion");
    expect(a.lines[1]).toMatchObject({ quantity: 1, amount: 320 });

    const shared = run(
      open("e01"),
      ev("e02", "order.item_added", fish),
      ev("e03", "order.split_set", {
        split: {
          by: "items",
          parts: [
            { partId: "a", lines: [{ lineId: "fish", units: 1, of: 2 }] },
            { partId: "b", lines: [{ lineId: "fish", units: 1, of: 2 }] },
          ],
        },
      }),
    );
    const half = buildReceipt(shared, outlet, staff, undefined, { partId: "b" });
    expect(half.lines[0]).toMatchObject({
      quantity: 850,
      unit: "kg",
      portion: { units: 1, of: 2 },
      amount: 2890,
    });
  });

  it("totals thousandths apart from pieces in the sales report", () => {
    const pieces = run(
      open("e11", {}),
      ev("e12", "order.item_added", { ...fish, lineId: "p1", unit: undefined, quantity: 2 }),
      ev("e13", "order.payment_recorded", {
        paymentId: "p2",
        method: "card",
        amount: sen(15_776),
        rounding: sen(0),
      }),
      ev("e14", "order.closed", { receiptNumber: "K1-T1-0002" }),
    );
    // The same product sold by the piece once (an old event, or a product changed later).
    const twice = run(
      open("e21"),
      ev("e22", "order.item_added", { ...fish, lineId: "f2", quantity: 1235 }),
      ev("e23", "order.payment_recorded", {
        paymentId: "p3",
        method: "card",
        amount: sen(9742),
        rounding: sen(0),
      }),
      ev("e24", "order.closed", { receiptNumber: "K1-T1-0003" }),
    );
    expect(pieces.conflicts).toEqual([]);
    const report = salesReport([paid(), { ...pieces, id: "o2" }, { ...twice, id: "o3" }], day);
    const siakap = report.items.filter((item) => item.productId === "siakap");
    expect(siakap).toEqual([
      expect.objectContaining({ unit: "kg", quantity: 2085, amount: 5780 + 8398 }),
      expect.objectContaining({ quantity: 2, amount: 13_600 }),
    ]);
    expect(siakap[1]).not.toHaveProperty("unit");
  });

  it("counts as one item in sales by staff, sold and given back", () => {
    const order = paid();
    const lines = refundLines(order, [{ lineId: "fish", quantity: 100 }]);
    const refunded = paid(
      ev("e07", "order.refunded", {
        refundId: "r1",
        method: "card",
        amount: refundTotal(order, lines),
        reason: "Too small",
        lines,
      }),
    );
    const [row] = salesByStaff([refunded], day);
    expect(row).toMatchObject({ quantity: 3, refundedQuantity: 1 });
  });
});

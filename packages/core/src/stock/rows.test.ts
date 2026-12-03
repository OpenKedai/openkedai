import { describe, expect, it } from "vitest";
import type { OrderEvent, StockEvent } from "../events";
import { sen } from "../money";
import { addItem, ev, itemPayload, open } from "../order/events.testkit";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { orderStockRows, stockEventRows, stockLevelsOf, stockQuantityOf, stockState } from "./rows";

const envelope = {
  schemaVersion: 1,
  tenantId: "t1",
  outletId: "kl1",
  deviceId: "dev-2",
  staffId: "staff-2",
  deviceSeq: 4,
  occurredAt: "2026-12-02T09:00:00+08:00",
};

function stock(event: Omit<StockEvent, keyof typeof envelope>): StockEvent {
  return { ...envelope, ...event } as StockEvent;
}

function order(events: OrderEvent[]): Order {
  const replayed = replayOrder(events);
  if (!replayed) throw new Error("no order");
  return replayed;
}

const close = (id: string) =>
  ev(id, "order.closed", { receiptNumber: "KL1-T1-0001" }, { staffId: "staff-3" });
const refund = (
  id: string,
  refundId: string,
  lines: { lineId: string; quantity: number; restock?: boolean }[],
) =>
  ev(id, "order.refunded", {
    refundId,
    method: "cash",
    amount: sen(0),
    reason: "Customer changed mind",
    lines: lines.map((line) => ({
      ...line,
      net: sen(0),
      tax: sen(0),
      serviceCharge: sen(0),
    })),
  });

describe("stockEventRows", () => {
  it("receives: one row per product, with reference and supplier", () => {
    const rows = stockEventRows(
      stock({
        id: "E1",
        type: "stock.received",
        payload: {
          movementId: "m1",
          lines: [
            { productId: "p1", quantity: 12_000 },
            { productId: "p2", quantity: 346 },
          ],
          supplier: "Kedai Borong",
          reference: "INV-9",
          note: "Morning delivery",
        },
      }),
    );
    expect(rows).toEqual([
      {
        id: "E1:p1",
        tenantId: "t1",
        outletId: "kl1",
        productId: "p1",
        kind: "received",
        delta: 12_000,
        quantity: 12_000,
        note: "Morning delivery",
        reference: "INV-9",
        supplier: "Kedai Borong",
        staffId: "staff-2",
        deviceId: "dev-2",
        eventId: "E1",
        occurredAt: "2026-12-02T09:00:00+08:00",
      },
      expect.objectContaining({ id: "E1:p2", delta: 346, quantity: 346 }),
    ]);
  });

  it("adjusts by a signed delta with its reason, and a repeated product counts once", () => {
    const rows = stockEventRows(
      stock({
        id: "E2",
        type: "stock.adjusted",
        payload: {
          movementId: "m2",
          lines: [
            { productId: "p1", delta: -2000 },
            { productId: "p1", delta: -5000 },
          ],
          reason: "damaged",
        },
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "adjusted", delta: -2000, quantity: 2000 });
    expect(rows[0]?.reason).toBe("damaged");
    expect(rows[0]).not.toHaveProperty("note");
    expect(rows[0]).not.toHaveProperty("reference");
  });

  it("counts as counted − expected, keeping both and the source", () => {
    const [row] = stockEventRows(
      stock({
        id: "E3",
        type: "stock.counted",
        payload: {
          takeId: "take-1",
          lines: [{ productId: "p1", counted: 7000, expected: 9000 }],
          source: "device",
        },
      }),
    );
    expect(row).toMatchObject({
      kind: "counted",
      delta: -2000,
      quantity: 7000,
      expected: 9000,
      reason: "device",
    });
  });
});

describe("stockQuantityOf", () => {
  const line = order([open("A"), addItem("B", "l1", 500)]).lines[0];
  if (!line) throw new Error("no line");

  it("is pieces × 1000, thousandths when measured, a label's estimate per unit", () => {
    expect(stockQuantityOf({ ...line, quantity: 3 })).toBe(3000);
    expect(stockQuantityOf({ ...line, quantity: 346, unit: "kg" })).toBe(346);
    expect(
      stockQuantityOf({
        ...line,
        scaleLabel: { code: "2000001004457", embedded: "price", estimatedQuantity: 412 },
      }),
    ).toBe(412);
    expect(
      stockQuantityOf({ ...line, scaleLabel: { code: "2000001004457", embedded: "price" } }),
    ).toBe(1000);
  });
});

describe("orderStockRows", () => {
  const sold = [
    open("A"),
    ev("B", "order.item_added", { ...itemPayload("l1", 500), quantity: 3 }),
    ev("C", "order.item_added", { ...itemPayload("l2", 1290), quantity: 346, unit: "kg" }),
    ev("D", "order.item_added", { ...itemPayload("l3", 100), productId: "custom" }),
    addItem("E", "l4", 300),
    ev("F", "order.item_voided", { lineId: "l4", reason: "Wrong item" }),
  ];

  it("moves nothing while open or once cancelled", () => {
    expect(orderStockRows(order(sold))).toEqual([]);
    const cancelled = [...sold, ev("G", "order.cancelled", { reason: "Left" })];
    expect(orderStockRows(order(cancelled))).toEqual([]);
  });

  it("takes each billable product line off when closed; not custom or voided lines", () => {
    const rows = orderStockRows(order([...sold, close("G")]));
    expect(rows).toEqual([
      {
        id: "o1:l1:sale",
        tenantId: "t1",
        outletId: "kl1",
        orderId: "o1",
        productId: "product-l1",
        kind: "sale",
        delta: -3000,
        quantity: 3000,
        reference: "KL1-T1-0001",
        staffId: "staff-3",
        deviceId: "dev-1",
        occurredAt: "2026-10-27T12:00:00+08:00",
      },
      expect.objectContaining({ id: "o1:l2:sale", delta: -346 }),
    ]);
  });

  it("leaves out lines moved to another order", () => {
    const moved = [
      open("A"),
      addItem("B", "l1", 500),
      addItem("C", "l2", 500),
      ev("D", "order.items_moved_out", {
        moveId: "mv",
        toOrderId: "o2",
        lines: [{ lineId: "l2", quantity: 1 }],
      }),
      close("E"),
    ];
    expect(orderStockRows(order(moved)).map((row) => row.id)).toEqual(["o1:l1:sale"]);
  });

  it("refunds 1 of 3 then 2 of 3 back on the shelf, adding up to the sale", () => {
    const rows = orderStockRows(
      order([
        ...sold,
        close("G"),
        refund("H", "r1", [{ lineId: "l1", quantity: 1 }]),
        refund("I", "r2", [{ lineId: "l1", quantity: 2, restock: true }]),
      ]),
    );
    const refunds = rows.filter((row) => row.kind === "refund");
    expect(refunds.map((row) => [row.id, row.delta])).toEqual([
      ["o1:r1:l1", 1000],
      ["o1:r2:l1", 2000],
    ]);
    expect(refunds[0]).toMatchObject({ reason: "Customer changed mind", staffId: "staff-1" });
    expect(stockLevelsOf(rows).get("kl1\0product-l1")).toBe(0);
  });

  it("writes off a refund: no change, but a row; thirds of a measured line add up", () => {
    const rows = orderStockRows(
      order([
        ...sold,
        close("G"),
        refund("H", "r1", [{ lineId: "l2", quantity: 100, restock: false }]),
        refund("I", "r2", [{ lineId: "l2", quantity: 246 }]),
        // A custom amount has no stock.
        refund("J", "r3", [{ lineId: "l3", quantity: 1 }]),
      ]),
    );
    const l2 = rows.filter((row) => row.productId === "product-l2");
    expect(l2.map((row) => [row.kind, row.delta, row.quantity])).toEqual([
      ["sale", -346, 346],
      ["written_off", 0, 100],
      ["refund", 246, 246],
    ]);
  });

  it("rounds a price label's estimate down per refund so refunds add up", () => {
    const label = { code: "2000001004457", embedded: "price" as const, estimatedQuantity: 1000 };
    const rows = orderStockRows(
      order([
        open("A"),
        ev("B", "order.item_added", { ...itemPayload("l1", 500), quantity: 3, scaleLabel: label }),
        close("C"),
        refund("D", "r1", [{ lineId: "l1", quantity: 1 }]),
        refund("E", "r2", [{ lineId: "l1", quantity: 1 }]),
        refund("F", "r3", [{ lineId: "l1", quantity: 1 }]),
      ]),
    );
    expect(rows.map((row) => row.delta)).toEqual([-3000, 1000, 1000, 1000]);
  });

  it("reads refunds from before ADR 0025: named lines, or the whole order", () => {
    const legacy = (id: string, refundId: string, lineIds?: string[]) =>
      ev(id, "order.refunded", {
        refundId,
        method: "cash",
        amount: sen(0),
        reason: "Old refund",
        ...(lineIds && { lineIds }),
      });
    const named = orderStockRows(order([...sold, close("G"), legacy("H", "r1", ["l2"])]));
    expect(named.filter((row) => row.kind === "refund").map((row) => row.id)).toEqual(["o1:r1:l2"]);
    const whole = orderStockRows(
      order([
        ...sold,
        close("G"),
        legacy("H", "r1"),
        legacy("I", "r2"),
        // Nothing of l1 is left after the whole order went back.
        refund("J", "r3", [{ lineId: "l1", quantity: 1 }]),
      ]),
    );
    expect(whole.filter((row) => row.kind === "refund").map((row) => [row.id, row.delta])).toEqual([
      ["o1:r1:l1", 3000],
      ["o1:r1:l2", 346],
    ]);
  });
});

describe("stockState", () => {
  it.each([
    [0, null, "out"],
    [-1000, 5000, "out"],
    [5000, 5000, "low"],
    [5001, 5000, "ok"],
    [1, null, "ok"],
  ] as const)("%i with low level %s is %s", (onHand, low, expected) => {
    expect(stockState(onHand, low)).toBe(expected);
  });
});

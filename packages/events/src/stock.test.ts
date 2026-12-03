import { describe, expect, it } from "vitest";
import { EventValidationError, parseEvent } from "./parse";
import { readEvent } from "./read";

const base = {
  id: "01JBQ5Z8X9K3M4N5P6Q7R8S9T0",
  schemaVersion: 1,
  tenantId: "t1",
  outletId: "kl1",
  deviceId: "dev-1",
  staffId: "staff-1",
  deviceSeq: 1,
  occurredAt: "2026-12-02T09:00:00+08:00",
};

const received = {
  ...base,
  type: "stock.received",
  payload: {
    movementId: "m1",
    lines: [{ productId: "p1", quantity: 12_000 }],
    supplier: "Kedai Borong",
    reference: "INV-9",
  },
};
const adjusted = {
  ...base,
  type: "stock.adjusted",
  payload: { movementId: "m2", lines: [{ productId: "p1", delta: -2000 }], reason: "damaged" },
};
const counted = {
  ...base,
  type: "stock.counted",
  payload: {
    takeId: "take-1",
    lines: [{ productId: "p1", counted: 0, expected: -3000 }],
    source: "device",
    note: "Shelf A",
  },
};

function refused(data: unknown, read: (data: unknown) => unknown = parseEvent): boolean {
  try {
    read(data);
    return false;
  } catch (error) {
    if (error instanceof EventValidationError) return true;
    throw error;
  }
}

describe("stock events (ADR 0040)", () => {
  it("parse and read as written", () => {
    for (const event of [received, adjusted, counted]) {
      expect(parseEvent(event)).toEqual(event);
      expect(readEvent(event)).toEqual(event);
    }
  });

  it("refuse an order id, a repeated product, empty lines and zero or fractional amounts", () => {
    expect(refused({ ...received, orderId: "o1" })).toBe(true);
    const lines = (payload: object) => ({
      ...adjusted,
      payload: { ...adjusted.payload, ...payload },
    });
    expect(
      refused(
        lines({
          lines: [
            { productId: "p1", delta: 1000 },
            { productId: "p1", delta: 2000 },
          ],
        }),
      ),
    ).toBe(true);
    expect(refused(lines({ lines: [] }))).toBe(true);
    expect(refused(lines({ lines: [{ productId: "p1", delta: 0 }] }))).toBe(true);
    expect(refused(lines({ lines: [{ productId: "p1", delta: 1.5 }] }))).toBe(true);
    expect(refused(lines({ lines: [{ productId: "p1", delta: 1e13 }] }))).toBe(true);
    expect(
      refused({
        ...received,
        payload: { ...received.payload, lines: [{ productId: "p1", quantity: 0 }] },
      }),
    ).toBe(true);
    expect(
      refused({
        ...counted,
        payload: { ...counted.payload, lines: [{ productId: "p1", counted: -1, expected: 0 }] },
      }),
    ).toBe(true);
    // A reason is a lowercase code, never free text.
    expect(refused(lines({ reason: "Fell off the shelf" }))).toBe(true);
  });

  it("read a reason code and fields from a newer release; still refuse a repeated product", () => {
    const newer = {
      ...adjusted,
      payload: { ...adjusted.payload, reason: "spoiled_in_transit", batch: "B-7" },
    };
    expect(readEvent(newer).payload).toEqual(newer.payload);
    const repeated = {
      ...counted,
      payload: {
        ...counted.payload,
        lines: [
          { productId: "p1", counted: 1000, expected: 0 },
          { productId: "p1", counted: 2000, expected: 0 },
        ],
      },
    };
    expect(refused(repeated, readEvent)).toBe(true);
  });

  it("refund lines carry restock both ways, and without it as before", () => {
    const refund = (restock?: boolean) => ({
      ...base,
      type: "order.refunded",
      orderId: "o1",
      payload: {
        refundId: "r1",
        method: "cash",
        amount: 500,
        reason: "Damaged box",
        lines: [
          {
            lineId: "l1",
            quantity: 1,
            net: 500,
            tax: 0,
            serviceCharge: 0,
            ...(restock !== undefined && { restock }),
          },
        ],
      },
    });
    for (const event of [refund(false), refund(true), refund()]) {
      expect(parseEvent(event)).toEqual(event);
      expect(readEvent(event)).toEqual(event);
    }
  });
});

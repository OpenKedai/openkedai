import { describe, expect, it } from "vitest";
import { EventValidationError, parseEvent } from "./parse";

const base = {
  id: "01JBQ5Z8X9K3M4N5P6Q7R8S9T0",
  schemaVersion: 1,
  tenantId: "t1",
  outletId: "kl1",
  deviceId: "dev-1",
  staffId: "staff-1",
  deviceSeq: 1,
  occurredAt: "2026-10-27T12:00:00+08:00",
};

const voided = (payload: unknown) => ({
  ...base,
  type: "order.item_voided",
  orderId: "o1",
  payload,
});

function issues(data: unknown): string[] {
  try {
    parseEvent(data);
  } catch (error) {
    if (error instanceof EventValidationError) return error.issues;
    throw error;
  }
  return [];
}

describe("parseEvent", () => {
  it("accepts valid order and shift events", () => {
    expect(parseEvent(voided({ lineId: "l1", reason: "Wrong item" }))).toMatchObject({
      type: "order.item_voided",
      payload: { reason: "Wrong item" },
    });
    expect(
      parseEvent({
        ...base,
        type: "shift.opened",
        receivedAt: "2026-10-27T04:00:01Z",
        payload: { shiftId: "s1", number: 1, openingFloat: 20000 },
      }),
    ).toMatchObject({ payload: { openingFloat: 20000 } });
  });

  it("requires a reason to void", () => {
    expect(issues(voided({ lineId: "l1", reason: "   " }))).toEqual([
      "payload.reason: A reason is required",
    ]);
    expect(issues(voided({ lineId: "l1" }))).toHaveLength(1);
  });

  it("requires an order id on order events only", () => {
    const { orderId: _, ...withoutOrder } = voided({ lineId: "l1", reason: "x" });
    expect(issues(withoutOrder)).toEqual([
      "orderId: Invalid input: expected string, received undefined",
    ]);
    const shift = {
      ...base,
      type: "shift.closed",
      orderId: "o1",
      payload: { shiftId: "s1", countedCash: 0 },
    };
    expect(issues(shift)).toHaveLength(1);
  });

  it("rejects malformed envelopes and payloads", () => {
    expect(issues({ ...voided({ lineId: "l1", reason: "x" }), id: "not-a-ulid" })).toEqual([
      "id: Expected a ULID",
    ]);
    expect(
      issues({ ...voided({ lineId: "l1", reason: "x" }), occurredAt: "2026-10-27 12:00" }),
    ).toHaveLength(1);
    expect(issues({ ...voided({ lineId: "l1", reason: "x" }), surprise: true })).toHaveLength(1);
    expect(
      issues({ ...voided({ lineId: "l1", reason: "x" }), type: "order.teleported" }),
    ).toHaveLength(1);
    expect(issues(null)).toHaveLength(1);
  });

  it("rejects money that is not whole sen", () => {
    const payment = (amount: number) => ({
      ...base,
      type: "order.payment_recorded",
      orderId: "o1",
      payload: { paymentId: "p1", method: "cash", amount, rounding: 0 },
    });
    expect(parseEvent(payment(1870)).payload).toMatchObject({ amount: 1870 });
    expect(issues(payment(18.7))).toEqual(["payload.amount: Expected a whole number of sen"]);
    expect(issues(payment(-5))).toEqual(["payload.amount: Expected zero or more"]);
  });

  it("stamps payments and closes with the shift they happened in", () => {
    const paid = {
      ...base,
      type: "order.payment_recorded",
      orderId: "o1",
      payload: { paymentId: "p1", method: "qr", amount: 1868, rounding: 0, shiftId: "s1" },
    };
    expect(parseEvent(paid).payload).toMatchObject({ shiftId: "s1" });
    const closed = { ...base, type: "order.closed", orderId: "o1" };
    expect(
      issues({ ...closed, payload: { receiptNumber: "K1-T1-0001", shiftId: "" } }),
    ).toHaveLength(1);
    const opened = { ...base, type: "shift.opened", payload: { shiftId: "s1", openingFloat: 0 } };
    expect(issues(opened)).toHaveLength(1);
    expect(issues({ ...opened, payload: { ...opened.payload, number: 0 } })).toHaveLength(1);
  });

  it("keeps a card payment's details, but never more than 4 digits of the card (M12)", () => {
    const paid = (details: Record<string, unknown>) => ({
      ...base,
      type: "order.payment_recorded",
      orderId: "o1",
      payload: { paymentId: "p1", method: "card", amount: 1868, rounding: 0, ...details },
    });
    const details = {
      authCode: "A1B2C3",
      cardBrand: "visa",
      last4: "4242",
      provider: { id: "stripe", ref: "pi_123", terminalId: "tmr_456" },
    };
    expect(parseEvent(paid(details)).payload).toMatchObject(details);
    expect(issues(paid({ last4: "4242424242424242" }))).toHaveLength(1);
    expect(issues(paid({ last4: "42a2" }))).toHaveLength(1);
    expect(issues(paid({ provider: { id: "stripe" } }))).toHaveLength(1);
    expect(issues(paid({ provider: { id: "stripe", ref: "pi", raw: {} } }))).toHaveLength(1);
  });

  it("accepts plugin payment types and order fields (ADR 0018)", () => {
    const paid = {
      ...base,
      type: "order.payment_recorded",
      orderId: "o1",
      payload: {
        paymentId: "p1",
        method: "ewallet",
        amount: 1868,
        rounding: 0,
        tender: { id: "grab:grabpay", name: "GrabPay" },
      },
    };
    expect(parseEvent(paid).payload).toMatchObject({ tender: { name: "GrabPay" } });
    expect(
      issues({ ...paid, payload: { ...paid.payload, tender: { id: "x", name: " " } } }),
    ).toHaveLength(1);

    const field = {
      fieldId: "d:plate",
      label: "Car plate",
      value: "WXY 1234",
      receipt: true,
      kitchen: false,
    };
    const fields = {
      ...base,
      type: "order.fields_set",
      orderId: "o1",
      payload: { fields: [field] },
    };
    expect(parseEvent(fields).payload).toEqual({ fields: [field] });
    expect(issues({ ...fields, payload: { fields: [] } })).toHaveLength(1);
    expect(issues({ ...fields, payload: { fields: [{ ...field, label: "" }] } })).toHaveLength(1);
    expect(
      issues({ ...fields, payload: { fields: [{ ...field, value: "x".repeat(201) }] } }),
    ).toHaveLength(1);
  });
});

describe("parseEvent: split bills, moves and tables (ADR 0025)", () => {
  const order = (type: string, payload: unknown) => ({ ...base, type, orderId: "o1", payload });

  it("accepts each new order event", () => {
    const item = {
      lineId: "n1",
      productId: "p1",
      name: "Teh tarik",
      unitPrice: 320,
      quantity: 1,
      modifiers: [],
      tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
      serviceCharge: true,
    };
    const valid = [
      order("order.opened", {
        channel: "dine_in",
        tableNumber: "5",
        tableId: "t5",
        pricing: "exclusive",
        serviceChargeBasisPoints: 1000,
        serviceChargeBase: "before_tax",
      }),
      order("order.item_added", { ...item, seat: 2 }),
      order("order.split_set", {
        split: {
          by: "items",
          parts: [
            { partId: "a", seat: 1, lines: [{ lineId: "l1", units: 1, of: 2 }] },
            { partId: "b", lines: [{ lineId: "l1", units: 1, of: 2 }] },
          ],
        },
      }),
      order("order.split_set", {
        split: { by: "amount", parts: [{ partId: "a", amount: 1000 }, { partId: "b" }] },
      }),
      order("order.split_set", { split: null }),
      order("order.part_closed", { partId: "a", receiptNumber: "KL1-T1-0001", shiftId: "s1" }),
      order("order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: 935,
        rounding: 1,
        partId: "a",
      }),
      order("order.items_moved_out", {
        moveId: "m1",
        toOrderId: "o2",
        lines: [{ lineId: "l1", quantity: 1 }],
      }),
      order("order.items_moved_in", {
        moveId: "m1",
        fromOrderId: "o0",
        lines: [
          {
            ...item,
            fromLineId: "l1",
            sentToKitchen: true,
            discount: { type: "percent", basisPoints: 500 },
          },
        ],
      }),
      order("order.table_set", { tableId: "t8", tableNumber: "8" }),
      order("order.table_set", {}),
      order("order.bill_printed", {}),
      order("order.cancelled", { reason: "merged", mergedInto: "o2" }),
      order("order.table_released", {}),
      order("order.kitchen_bumped", { stationId: "grill", lineIds: ["l1", "l2"] }),
      order("order.kitchen_recalled", { stationId: "grill", lineIds: ["l1"] }),
      order("order.refunded", {
        refundId: "r1",
        method: "cash",
        amount: 1160,
        rounding: 0,
        reason: "Cold",
        lines: [{ lineId: "l1", quantity: 1, net: 1000, tax: 60, serviceCharge: 100 }],
      }),
    ];
    for (const event of valid) expect(issues(event)).toEqual([]);
  });

  it("rejects what doesn't fit", () => {
    expect(issues(order("order.cancelled", { reason: "" }))).toEqual([
      "payload.reason: A reason is required",
    ]);
    expect(issues(order("order.bill_printed", { extra: 1 })).length).toBeGreaterThan(0);
    expect(
      issues(order("order.kitchen_bumped", { stationId: "grill", lineIds: [] })).length,
    ).toBeGreaterThan(0);
    expect(
      issues(order("order.split_set", { split: { by: "seats", parts: [] } })).length,
    ).toBeGreaterThan(0);
    expect(
      issues(order("order.items_moved_out", { moveId: "m1", toOrderId: "o2", lines: [] })).length,
    ).toBeGreaterThan(0);
    expect(issues(order("order.item_added", { lineId: "l1", seat: 100 })).length).toBeGreaterThan(
      0,
    );
  });
});

describe("attendance and sold-by (ADR 0034)", () => {
  const staff = (type: string, payload: unknown) => ({ ...base, type, payload });

  it("accepts clocking in and out for a staff member, never on an order", () => {
    expect(parseEvent(staff("staff.clocked_in", { staffMemberId: "ali" }))).toMatchObject({
      payload: { staffMemberId: "ali" },
    });
    expect(parseEvent(staff("staff.clocked_out", { staffMemberId: "ali" }))).toMatchObject({
      type: "staff.clocked_out",
    });
    expect(
      issues({ ...staff("staff.clocked_in", { staffMemberId: "ali" }), orderId: "o1" }),
    ).toHaveLength(1);
    expect(issues(staff("staff.clocked_in", {}))).toHaveLength(1);
  });

  it("checks corrections: a reason, and a clock time with its offset", () => {
    const correction = (payload: object) =>
      staff("staff.attendance_corrected", { staffMemberId: "ali", reason: "Forgot", ...payload });
    const at = "2026-11-02T17:00:00+08:00";
    expect(parseEvent(correction({ remove: "e1", add: { kind: "out", at } }))).toMatchObject({
      payload: { add: { kind: "out" } },
    });
    expect(issues(correction({ reason: " ", remove: "e1" }))).toEqual([
      "payload.reason: A reason is required",
    ]);
    expect(issues(correction({ add: { kind: "out", at: "2026-11-02 17:00" } }))).toHaveLength(1);
    expect(issues(correction({ add: { kind: "break", at } }))).toHaveLength(1);
  });

  it("accepts who sold a line, when added or changed", () => {
    const item = {
      ...base,
      type: "order.item_added",
      orderId: "o1",
      payload: {
        lineId: "l1",
        productId: "p1",
        name: "Kopi",
        unitPrice: 320,
        quantity: 1,
        modifiers: [],
        tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
        serviceCharge: true,
        soldBy: "siti",
      },
    };
    expect(parseEvent(item)).toMatchObject({ payload: { soldBy: "siti" } });
    expect(issues({ ...item, payload: { ...item.payload, soldBy: "" } })).toHaveLength(1);
    const changed = {
      ...base,
      type: "order.item_changed",
      orderId: "o1",
      payload: { lineId: "l1", soldBy: "siti" },
    };
    expect(parseEvent(changed)).toMatchObject({ payload: { soldBy: "siti" } });
  });

  it("accepts a retail order and a price entered at the till (ADR 0038)", () => {
    const opened = {
      ...base,
      schemaVersion: 2,
      type: "order.opened",
      orderId: "o1",
      payload: {
        channel: "retail",
        pricing: "inclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
    };
    expect(parseEvent(opened)).toMatchObject({ schemaVersion: 2, payload: { channel: "retail" } });
    expect(issues({ ...opened, payload: { ...opened.payload, channel: "kiosk" } })).toHaveLength(1);
    const line = {
      lineId: "l1",
      productId: "custom",
      name: "Custom amount",
      unitPrice: 1000,
      quantity: 1,
      modifiers: [],
      tax: { code: "NT", kind: "not_taxable", rateBasisPoints: 0 },
      serviceCharge: false,
      priceEntered: true,
    };
    const item = { ...base, type: "order.item_added", orderId: "o1", payload: line };
    expect(parseEvent(item)).toMatchObject({ payload: { priceEntered: true } });
    expect(issues({ ...item, payload: { ...line, priceEntered: false } })).toHaveLength(1);
    const movedIn = {
      ...base,
      type: "order.items_moved_in",
      orderId: "o2",
      payload: {
        moveId: "m1",
        fromOrderId: "o1",
        lines: [{ ...line, lineId: "n1", fromLineId: "l1" }],
      },
    };
    expect(parseEvent(movedIn)).toMatchObject({ payload: { lines: [{ priceEntered: true }] } });
  });
});

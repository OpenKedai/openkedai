import { type OrderEvent, replayOrder, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { describe, expect, it } from "vitest";
import { exportCsv } from "./csv";

const at = "2026-11-01T12:00:00+08:00";
const base = {
  schemaVersion: 1,
  tenantId: "t1",
  outletId: "kl1",
  deviceId: "dev-1",
  staffId: "staff-1",
  orderId: "o1",
  deviceSeq: 1,
  occurredAt: at,
};
const events = [
  {
    ...base,
    id: "e1",
    type: "order.opened",
    payload: {
      channel: "dine_in",
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
      serviceChargeBase: "before_tax",
    },
  },
  {
    ...base,
    id: "e2",
    type: "order.item_added",
    payload: {
      lineId: "l1",
      productId: "p1",
      name: '=HYPERLINK("x"), "big"',
      unitPrice: sen(1290),
      quantity: 1,
      modifiers: [{ modifierId: "m1", name: "Ais", price: sen(0) }],
      tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
      serviceCharge: true,
    },
  },
  {
    ...base,
    id: "e3",
    type: "order.payment_recorded",
    payload: {
      paymentId: "p1",
      method: "cash",
      amount: sen(1870),
      rounding: sen(2),
      tendered: sen(2000),
      change: sen(130),
    },
  },
  { ...base, id: "e4", type: "order.closed", payload: { receiptNumber: "K1-T1-0001" } },
  {
    ...base,
    id: "e5",
    type: "order.refunded",
    occurredAt: "2026-11-02T09:00:00+08:00",
    payload: { refundId: "r1", method: "cash", amount: sen(500), reason: "Wrong order" },
  },
] as OrderEvent[];
const order = replayOrder(events);
const names = { staff: { "staff-1": "Aminah" }, devices: { "dev-1": "Counter" } };
const period = { from: "2026-11-01", to: "2026-11-02" };

describe("exportCsv", () => {
  it("writes orders with money as plain decimals", () => {
    if (!order) throw new Error("no order");
    const csv = exportCsv("orders", [order], period, names, malaysia);
    const [header, row] = csv.trim().split("\r\n");
    expect(header).toBe(
      "receipt_number,closed_at,opened_at,channel,table,device,closed_by,items_total,discount,subtotal,service_charge,tax,total,rounding,paid,refunded",
    );
    expect(row).toBe(
      `K1-T1-0001,${at},${at},dine_in,,Counter,Aminah,12.90,0.00,12.90,1.29,0.77,14.96,0.02,18.70,5.00`,
    );
  });

  it("quotes text and keeps it from being read as a formula", () => {
    if (!order) throw new Error("no order");
    const csv = exportCsv("lines", [order], period, names, malaysia);
    expect(csv.split("\r\n")[1]).toBe(
      `K1-T1-0001,${at},p1,"'=HYPERLINK(""x""), ""big""",Ais,1,,12.90,12.90,0.00,12.90,SR6,0.77`,
    );
  });

  it("lists payments and refunds by when they happened", () => {
    if (!order) throw new Error("no order");
    const rows = exportCsv("payments", [order], period, names, malaysia).trim().split("\r\n");
    expect(rows.slice(1)).toEqual([
      `payment,${at},K1-T1-0001,cash,,18.70,0.02,20.00,1.30,,Aminah`,
      "refund,2026-11-02T09:00:00+08:00,K1-T1-0001,cash,Wrong order,-5.00,0.00,,,,Aminah",
    ]);
    expect(
      exportCsv("payments", [order], { from: "2026-11-02", to: "2026-11-02" }, names, malaysia)
        .trim()
        .split("\r\n"),
    ).toHaveLength(2);
  });

  it("writes a retail order's channel as retail (ADR 0038)", () => {
    const retail = replayOrder(
      events.slice(0, 4).map((event) =>
        event.type === "order.opened"
          ? ({
              ...event,
              payload: { ...event.payload, channel: "retail", serviceChargeBasisPoints: 0 },
            } as OrderEvent)
          : event,
      ),
    );
    if (!retail) throw new Error("no order");
    const [, row] = exportCsv("orders", [retail], period, names, malaysia).trim().split("\r\n");
    expect(row?.split(",")[3]).toBe("retail");
  });
});

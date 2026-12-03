import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Money, orderBill, type SalesChannel, sen, sum } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { addItem, getOrder, openOrder, pay, setBillDiscount, voidItem } from "./orders";
import { setUp } from "./setup";
import {
  closeShift,
  currentShift,
  moveCash,
  openShift,
  recentShifts,
  reportFor,
  ShiftRequiredError,
  setShiftsRequired,
  shiftsRequired,
} from "./shifts";

const dir = mkdtempSync(join(tmpdir(), "openkedai-shift-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let open: OpenDatabase;
let ctx: PosContext;
let staffId: string;
let file = 0;

beforeEach(async () => {
  open = await openDatabase(join(dir, `shift-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Kedai Kopi Aminah",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: true,
  });
  const loaded = await loadPosContext(open.db, open.events, malaysia, () => new Date());
  if (!loaded) throw new Error("not set up");
  ctx = loaded;
  staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
});
afterEach(() => open.close());

async function sell(
  items: string[],
  {
    channel = "dine_in",
    discount = false,
    voidFirst = false,
  }: { channel?: SalesChannel; discount?: boolean; voidFirst?: boolean } = {},
) {
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  const order = await openOrder(ctx, staffId, { channel });
  for (const name of items) {
    const product = catalog.products.find((candidate) => candidate.name === name);
    if (!product) throw new Error(`no ${name}`);
    await addItem(ctx, staffId, order.id, { product, modifiers: [], quantity: 1 });
  }
  if (voidFirst) {
    const first = (await getOrder(ctx, order.id)).lines[0];
    await voidItem(ctx, staffId, order.id, first?.lineId ?? "", "Out of stock");
  }
  if (discount) {
    await setBillDiscount(ctx, staffId, order.id, { type: "percent", basisPoints: 1000 });
  }
  return order.id;
}

describe("shifts", () => {
  it("needs an open shift to take payments, unless the device says otherwise", async () => {
    expect(await shiftsRequired(ctx)).toBe(true);
    const orderId = await sell(["Teh Tarik"]);
    await expect(pay(ctx, staffId, orderId, { method: "card" })).rejects.toBeInstanceOf(
      ShiftRequiredError,
    );
    expect((await getOrder(ctx, orderId)).payments).toEqual([]);

    await setShiftsRequired(ctx, false);
    expect(await shiftsRequired(ctx)).toBe(false);
    const paid = await pay(ctx, staffId, orderId, { method: "card" });
    expect(paid.closed).toBe(true);
    expect(paid.order.payments[0]?.shiftId).toBeUndefined();
    expect(paid.order.closed?.shiftId).toBeUndefined();
    await setShiftsRequired(ctx, true);
    expect(await shiftsRequired(ctx)).toBe(true);
  });

  it("Z-report totals equal the sum of the shift's orders (seeded)", async () => {
    const shift = await openShift(ctx, staffId, sen(20000));
    expect(shift).toMatchObject({ number: 1, status: "open", openingFloat: 20000 });
    await expect(openShift(ctx, staffId, sen(0))).rejects.toThrow(/already open/);

    // Held from before: opened now, paid later in the shift.
    const held = await sell(["Roti Canai", "Kopi O"]);
    const a = await sell(["Nasi Lemak", "Teh Tarik"]);
    await pay(ctx, staffId, a, { method: "cash", tendered: sen(2000) });
    const b = await sell(["Mee Goreng Mamak", "Nasi Ayam", "Canned drink"], {
      channel: "takeaway",
      discount: true,
      voidFirst: true,
    });
    await pay(ctx, staffId, b, { method: "card", reference: "AUTH 9" });
    const c = await sell(["Nasi Ayam", "Teh Tarik"]);
    await pay(ctx, staffId, c, { method: "cash", tendered: sen(1000) });
    await pay(ctx, staffId, c, { method: "qr" });
    await pay(ctx, staffId, held, { method: "ewallet" });
    const stillOpen = await sell(["Kopi O"]);

    await moveCash(ctx, staffId, { direction: "in", amount: sen(5000), reason: " Float top-up " });
    await moveCash(ctx, staffId, { direction: "out", amount: sen(1250), reason: "Ice" });
    await expect(
      moveCash(ctx, staffId, { direction: "out", amount: sen(0), reason: "x" }),
    ).rejects.toThrow(/amount/);
    await expect(
      moveCash(ctx, staffId, { direction: "out", amount: sen(100), reason: "  " }),
    ).rejects.toThrow(/reason/);

    const x = await reportFor(ctx, shift.id);
    expect(x).toMatchObject({ kind: "X", openOrders: 1 });

    const orders = await Promise.all([a, b, c, held].map((id) => getOrder(ctx, id)));
    const bills = orders.map(orderBill);
    const total = (pick: (bill: (typeof bills)[number]) => Money) => sum(bills.map(pick));
    const cashPaid = sum(
      orders
        .flatMap((order) => order.payments.filter((p) => p.method === "cash"))
        .map((p) => p.amount),
    );
    const rounding = sum(orders.flatMap((order) => order.payments).map((p) => p.rounding));

    const z = await closeShift(ctx, staffId, sen(20000 + 5000 - 1250 + cashPaid - 10));
    expect(z.kind).toBe("Z");
    expect(z.sales).toMatchObject({
      orders: 4,
      itemsTotal: total((bill) => bill.itemsTotal),
      discountTotal: total((bill) => bill.discountTotal),
      subtotal: total((bill) => bill.subtotal),
      serviceCharge: total((bill) => bill.serviceCharge),
      taxTotal: total((bill) => bill.taxTotal),
      total: total((bill) => bill.total),
    });
    expect(sum(z.sales.taxes.map((tax) => tax.tax))).toBe(z.sales.taxTotal);
    expect(z.rounding).toBe(rounding);
    expect(z.collected).toBe(sum([z.sales.total, z.rounding]));
    expect(z.tenders.map((tender) => [tender.method, tender.count])).toEqual([
      ["cash", 2],
      ["card", 1],
      ["qr", 1],
      ["ewallet", 1],
    ]);
    expect(z.voids.count).toBe(1);
    expect(z.discounts.count).toBe(1);
    expect(z.openOrders).toBe(0);
    expect(z.cash).toMatchObject({
      openingFloat: 20000,
      sales: cashPaid,
      paidIn: 5000,
      paidOut: 1250,
      expected: 20000 + 5000 - 1250 + cashPaid,
      variance: -10,
    });
    expect((await getOrder(ctx, stillOpen)).status).toBe("open");

    // Closed: no more movements or closes, payments need a new shift.
    expect(await currentShift(ctx)).toBeNull();
    await expect(
      moveCash(ctx, staffId, { direction: "in", amount: sen(100), reason: "x" }),
    ).rejects.toThrow(/No shift is open/);
    await expect(closeShift(ctx, staffId, sen(0))).rejects.toThrow(/No shift is open/);
    await expect(pay(ctx, staffId, stillOpen, { method: "card" })).rejects.toThrow(/Open a shift/);

    // The next shift is #2 and gets the order left open.
    const next = await openShift(ctx, staffId, sen(20000));
    expect(next.number).toBe(2);
    await pay(ctx, staffId, stillOpen, { method: "card" });
    const second = await reportFor(ctx, next.id);
    expect(second.sales.orders).toBe(1);
    expect(await reportFor(ctx, shift.id)).toEqual(z);
    expect((await recentShifts(ctx)).map((s) => [s.number, s.status])).toEqual([
      [2, "open"],
      [1, "closed"],
    ]);
    await expect(reportFor(ctx, "missing")).rejects.toThrow(/not found/);
  });
});

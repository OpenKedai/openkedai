import { parseReceiptCode, receiptCodeFor, sen } from "@openkedai/core";
import { createEventFactory } from "@openkedai/events";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getOrder, openOrderWithItem, pay } from "./orders";
import {
  findReceiptByCode,
  RECEIPT_SEARCH_DAYS,
  receiptBarcodeOn,
  receiptCodeLabel,
  searchReceipts,
  setReceiptBarcode,
} from "./receipt-lookup";
import { RETAIL_OPENING } from "./retail-orders";
import { equalSplit, splitBill } from "./split";
import { type Shop, startShop } from "./till.testkit";

let shop: Shop;
beforeEach(async () => {
  shop = await startShop();
});
afterEach(() => shop.close());

/** Sells one water for cash and returns the closed order. */
async function sale() {
  const water = await shop.product("Air Mineral 500ml");
  const order = await openOrderWithItem(shop.ctx, shop.owner.id, RETAIL_OPENING, {
    product: water,
    modifiers: [],
    quantity: 1,
  });
  return (await pay(shop.ctx, shop.owner.id, order.id, { method: "cash", tendered: sen(500) }))
    .order;
}

/** The code its receipt prints. */
function codeOf(receiptNumber: string, at: string) {
  const text = receiptCodeFor(receiptNumber, at);
  const code = text ? parseReceiptCode(text) : null;
  if (!code) throw new Error(`no code for ${receiptNumber}`);
  return code;
}

describe("a scanned receipt code", () => {
  it("opens this till's sale, and says which receipt it was when it isn't here", async () => {
    const order = await sale();
    expect(order.closed?.receiptNumber).toBe("K1-T1-0001");
    const code = codeOf("K1-T1-0001", order.closed?.at ?? "");
    const found = await findReceiptByCode(shop.ctx, code);
    expect(found).toMatchObject({ kind: "found", found: { order: { id: order.id } } });

    expect(await findReceiptByCode(shop.ctx, { ...code, count: 2 })).toEqual({
      kind: "missing",
      code: { ...code, count: 2 },
      deviceCode: "T1",
      elsewhere: false,
    });
    const other = { ...code, deviceNumber: 3 };
    expect(await findReceiptByCode(shop.ctx, other)).toMatchObject({
      kind: "missing",
      deviceCode: "T3",
      elsewhere: true,
    });
    // Same number, another day: not this sale.
    expect(await findReceiptByCode(shop.ctx, { ...code, date: "2026-12-01" })).toMatchObject({
      kind: "missing",
    });
  });

  it("opens a sale another till paid, once its events are here", async () => {
    const { ctx } = shop;
    let seq = 0;
    const create = createEventFactory({
      tenantId: ctx.tenantId,
      outletId: ctx.outletId,
      deviceId: "device-t2",
      nextDeviceSeq: () => ++seq,
      now: () => new Date("2026-12-01T10:00:00Z"),
    });
    const meta = { staffId: shop.owner.id, orderId: "order-from-t2" };
    // As if pulled from the hub: T2's sale of yesterday.
    await ctx.events.append([
      create(
        "order.opened",
        {
          channel: "retail",
          pricing: "inclusive",
          serviceChargeBasisPoints: 0,
          serviceChargeBase: "before_tax",
        },
        meta,
      ),
      create(
        "order.payment_recorded",
        { paymentId: "p-t2", method: "cash", amount: sen(180), rounding: sen(0) },
        meta,
      ),
      create("order.closed", { receiptNumber: "K1-T2-0007" }, meta),
    ]);
    const closed = await getOrder(ctx, "order-from-t2");
    const code = codeOf("K1-T2-0007", closed.closed?.at ?? "");
    expect(await findReceiptByCode(ctx, code)).toMatchObject({
      kind: "found",
      found: { order: { id: "order-from-t2" } },
    });
  });

  it("opens the part of a split bill it names", async () => {
    const water = await shop.product("Air Mineral 500ml");
    const order = await openOrderWithItem(shop.ctx, shop.owner.id, RETAIL_OPENING, {
      product: water,
      modifiers: [],
      quantity: 2,
    });
    const split = await splitBill(shop.ctx, shop.owner.id, order.id, equalSplit(2));
    const [first, second] = split.split?.parts ?? [];
    if (!first || !second) throw new Error("no parts");
    for (const part of [first, second]) {
      await pay(shop.ctx, shop.owner.id, order.id, { method: "card" }, part.partId);
    }
    const paid = await getOrder(shop.ctx, order.id);
    const at = paid.closed?.at ?? "";
    const scan = await findReceiptByCode(shop.ctx, codeOf("K1-T1-0001/2", at));
    expect(scan).toMatchObject({ kind: "found", found: { partId: second.partId } });
    expect(await findReceiptByCode(shop.ctx, codeOf("K1-T1-0001/3", at))).toMatchObject({
      kind: "missing",
    });
    // Typed without the part: both parts.
    const listed = await searchReceipts(shop.ctx, "0001");
    expect(listed.map((found) => found.partId)).toEqual([first.partId, second.partId]);
  });
});

describe("the Paid tab's receipt search", () => {
  it("finds a sale by its number in any form, newest first", async () => {
    const one = await sale();
    shop.clock.now = new Date("2026-12-02T07:00:00Z");
    const two = await sale();
    for (const text of ["1", "0001", "T1-0001", "K1-T1-0001", " k1-t1-0001 "]) {
      expect((await searchReceipts(shop.ctx, text)).map((found) => found.order.id)).toEqual([
        one.id,
      ]);
    }
    const code = receiptCodeFor("K1-T1-0002", two.closed?.at ?? "") ?? "";
    expect((await searchReceipts(shop.ctx, code)).map((found) => found.order.id)).toEqual([two.id]);
    expect(await searchReceipts(shop.ctx, "milo")).toEqual([]);
    expect(await searchReceipts(shop.ctx, "T2-0001")).toEqual([]);
    expect(await searchReceipts(shop.ctx, "0001/2")).toEqual([]);
  });

  it("looks back 90 days; a scanned code finds any date", async () => {
    const old = await sale();
    shop.clock.now = new Date("2027-03-15T06:00:00Z");
    expect(RECEIPT_SEARCH_DAYS).toBe(90);
    expect(await searchReceipts(shop.ctx, "0001")).toEqual([]);
    expect(await searchReceipts(shop.ctx, "0001", 120)).toHaveLength(1);
    const code = receiptCodeFor("K1-T1-0001", old.closed?.at ?? "") ?? "";
    expect(await searchReceipts(shop.ctx, code)).toHaveLength(1);
  });
});

describe("receiptCodeLabel", () => {
  it("names the till and the day's count as the receipt number ends", () => {
    const at = "2026-12-02T14:03:11.000+08:00";
    const whole = parseReceiptCode(receiptCodeFor("KL1-T2-0042", at) ?? "");
    const part = parseReceiptCode(receiptCodeFor("KL1-T2-0042/2", at) ?? "");
    if (!whole || !part) throw new Error("codes");
    expect(receiptCodeLabel(whole)).toBe("T2-0042");
    expect(receiptCodeLabel(part)).toBe("T2-0042/2");
  });
});

describe("barcode on receipts", () => {
  it("is on until turned off on this device", async () => {
    expect(await receiptBarcodeOn(shop.ctx)).toBe(true);
    await setReceiptBarcode(shop.ctx, false);
    expect(await receiptBarcodeOn(shop.ctx)).toBe(false);
    await setReceiptBarcode(shop.ctx, true);
    expect(await receiptBarcodeOn(shop.ctx)).toBe(true);
  });
});

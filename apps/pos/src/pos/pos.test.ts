import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildReceipt, orderBill, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import {
  findStaffByPin,
  getOrganization,
  getOutlet,
  loadCatalog,
  updateOutlet,
} from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { currentOutlet, loadPosContext, type PosContext, scopeOf } from "./context";
import { missingFields, OrderFieldError, setOrderFields } from "./order-fields";
import {
  addItem,
  getOrder,
  listOpenOrders,
  openOrder,
  pay,
  setBillDiscount,
  voidItem,
} from "./orders";

import { isSetUp, setUp } from "./setup";
import { currentShift, openShift } from "./shifts";

const dir = mkdtempSync(join(tmpdir(), "openkedai-pos-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let file = 0;
let open: OpenDatabase;
let ctx: PosContext;
let staffId: string;
const clock = () => new Date("2026-10-27T04:30:00Z"); // 12:30 in Kuala Lumpur

async function start(path: string, sst: string | null = "W10-1808-32000123") {
  open = await openDatabase(path);
  if (!(await isSetUp(open.db))) {
    await setUp(open.db, malaysia, {
      outletName: "Kedai Kopi Aminah",
      ownerName: "Aminah",
      pin: "1234",
      taxRegistrationNumber: sst,
      sampleMenu: true,
    });
  }
  const loaded = await loadPosContext(open.db, open.events, malaysia, clock);
  if (!loaded) throw new Error("not set up");
  ctx = loaded;
  staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  if (!(await currentShift(ctx))) await openShift(ctx, staffId, sen(20000));
}

async function product(name: string) {
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  const found = catalog.products.find((p) => p.name === name);
  if (!found) throw new Error(`no ${name}`);
  return { found, catalog };
}

async function add(orderId: string, name: string, modifierNames: string[] = []) {
  const { found, catalog } = await product(name);
  const all = catalog.modifierGroups.flatMap((g) => g.modifiers);
  const modifiers = modifierNames
    .map((n) => all.find((m) => m.name === n))
    .filter((m) => m !== undefined);
  return addItem(ctx, staffId, orderId, { product: found, modifiers, quantity: 1 });
}

describe("POS in single-device mode", () => {
  beforeEach(async () => {
    await start(join(dir, `pos-${++file}.sqlite`));
  });

  it("sets up a fresh device once, with the owner and a sample menu", async () => {
    expect(await isSetUp(open.db)).toBe(true);
    expect(staffId).not.toBe("");
    const { catalog } = await product("Nasi Lemak");
    expect(catalog.categories.map((c) => c.name)).toEqual(["Makanan", "Minuman", "Lain-lain"]);
    // The shop's legal entity (ADR 0033), for the business profile.
    const outlet = await getOutlet(open.db, ctx.outletId);
    expect(outlet?.organizationId).toBe(ctx.tenantId);
    expect(await getOrganization(open.db, ctx.tenantId)).toMatchObject({ businessProfile: null });
    await expect(
      setUp(open.db, malaysia, {
        outletName: "x",
        ownerName: "y",
        pin: "1234",
        taxRegistrationNumber: null,
        sampleMenu: false,
      }),
    ).rejects.toThrow(/already set up/);
    open.close();
  });

  it("sells V1 dine-in: card then cash, rounding only the cash, with change and a receipt number", async () => {
    const opened = await openOrder(ctx, staffId, { channel: "dine_in", tableNumber: " 12 " });
    expect(opened).toMatchObject({
      tableNumber: "12",
      serviceChargeBasisPoints: 1000,
      pricing: "exclusive",
    });
    await add(opened.id, "Nasi Lemak");
    const order = await add(opened.id, "Teh Tarik", ["Panas", "Kurang manis"]);
    expect(orderBill(order)).toMatchObject({
      subtotal: 1610,
      serviceCharge: 161,
      taxTotal: 97,
      total: 1868,
    });

    const card = await pay(ctx, staffId, opened.id, {
      method: "card",
      amount: sen(1000),
      reference: "AUTH 123",
    });
    expect(card.closed).toBe(false);
    const cash = await pay(ctx, staffId, opened.id, { method: "cash", tendered: sen(2000) });
    expect(cash).toMatchObject({ closed: true, change: 1130 }); // 8.68 → 8.70 due, 20.00 tendered
    expect(cash.order.payments.map((p) => [p.method, p.amount, p.rounding])).toEqual([
      ["card", 1000, 0],
      ["cash", 870, 2],
    ]);
    expect(cash.order.closed?.receiptNumber).toBe("K1-T1-0001");

    const receipt = buildReceipt(
      cash.order,
      await currentOutlet(ctx),
      new Map([[staffId, "Aminah"]]),
    );
    expect(receipt).toMatchObject({
      total: 1868,
      rounding: 2,
      totalPaid: 1870,
      change: 1130,
      staffName: "Aminah",
      taxRegistrationNumber: "W10-1808-32000123",
    });
    expect(receipt.lines[1]).toMatchObject({
      name: "Teh Tarik",
      modifiers: ["Panas", "Kurang manis"],
    });
    await expect(pay(ctx, staffId, opened.id, { method: "card" })).rejects.toThrow(
      /Nothing is left/,
    );
    open.close();
  });

  it("sells V2 takeaway without service charge, and V6 with a bill discount", async () => {
    const takeaway = await openOrder(ctx, staffId, { channel: "takeaway" });
    await add(takeaway.id, "Nasi Ayam");
    await add(takeaway.id, "Takeaway packaging");
    const v2 = await add(takeaway.id, "Canned drink");
    expect(orderBill(v2)).toMatchObject({ serviceCharge: 0, taxTotal: 83, total: 1383 });

    const dineIn = await openOrder(ctx, staffId, { channel: "dine_in" });
    await add(dineIn.id, "Nasi Lemak");
    await add(dineIn.id, "Teh Tarik", ["Panas"]);
    const v6 = await setBillDiscount(ctx, staffId, dineIn.id, {
      type: "percent",
      basisPoints: 1000,
    });
    expect(orderBill(v6)).toMatchObject({
      subtotal: 1449,
      serviceCharge: 145,
      taxTotal: 87,
      total: 1681,
    });
    const paid = await pay(ctx, staffId, dineIn.id, { method: "cash", tendered: sen(1680) });
    expect(paid).toMatchObject({ closed: true, change: 0 }); // 16.81 rounds down to 16.80
    open.close();
  });

  it("holds and recalls orders, and voids need a reason", async () => {
    const first = await openOrder(ctx, staffId, { channel: "dine_in", tableNumber: "3" });
    const second = await openOrder(ctx, staffId, { channel: "takeaway" });
    const withItem = await add(first.id, "Roti Canai");
    await expect(
      voidItem(ctx, staffId, first.id, withItem.lines[0]?.lineId ?? "", " "),
    ).rejects.toThrow(/reason/i);
    await voidItem(ctx, staffId, first.id, withItem.lines[0]?.lineId ?? "", "Customer left");
    expect((await listOpenOrders(ctx)).map((o) => o.id)).toEqual([first.id, second.id]);

    await add(second.id, "Kopi O", ["Ais"]);
    await pay(ctx, staffId, second.id, { method: "qr" });
    expect((await listOpenOrders(ctx)).map((o) => o.id)).toEqual([first.id]);
    open.close();
  });

  it("uses NT for every item when the outlet is not registered (V4)", async () => {
    await updateOutlet(open.db, ctx.outletId, { taxRegistrationNumber: null });
    const order = await openOrder(ctx, staffId, { channel: "takeaway" });
    const sold = await add(order.id, "Roti Canai");
    expect(sold.lines[0]?.tax).toEqual({ code: "NT", kind: "not_taxable", rateBasisPoints: 0 });
    expect(orderBill(sold).taxTotal).toBe(0);
    open.close();
  });

  it("keeps everything across an app restart, and part cash payments are not rounded", async () => {
    const path = join(dir, "restart.sqlite");
    open.close();
    await start(path);
    const order = await openOrder(ctx, staffId, { channel: "takeaway" });
    await add(order.id, "Nasi Lemak"); // 12.90 + SST 0.77 = 13.67
    const part = await pay(ctx, staffId, order.id, { method: "cash", tendered: sen(1000) });
    expect(part.order.payments[0]).toMatchObject({ amount: 1000, rounding: 0, change: 0 });
    open.close();

    await start(path);
    const [reloaded] = await listOpenOrders(ctx);
    expect(reloaded?.id).toBe(order.id);
    const finished = await pay(ctx, staffId, order.id, { method: "cash", tendered: sen(500) });
    // 3.67 left, rounds to 3.65 in cash; the sequence numbers continue after the restart.
    expect(finished).toMatchObject({ closed: true, change: 135 });
    expect(finished.order.payments[1]).toMatchObject({ amount: 365, rounding: -2 });
    const seqs = (await ctx.events.forOrder(order.id)).map((e) => e.deviceSeq);
    expect(new Set(seqs).size).toBe(seqs.length);
    open.close();
  });

  it("takes plugin payment types and order fields (ADR 0018)", async () => {
    const extras = {
      tenders: [],
      receiptBlocks: [],
      orderFields: [
        {
          id: "drive:plate",
          label: { en: "Car plate", ms: "No. plat" },
          type: "text" as const,
          required: true,
          maxLength: 10,
          channels: ["takeaway" as const],
          print: { receipt: true, kitchen: false },
        },
        {
          id: "drive:pager",
          label: "Pager",
          type: "number" as const,
          required: false,
          maxLength: 3,
          print: { receipt: false, kitchen: true },
        },
      ],
    };
    const [plate, pager] = extras.orderFields as [
      (typeof extras.orderFields)[0],
      (typeof extras.orderFields)[1],
    ];
    const order = await openOrder(ctx, staffId, { channel: "takeaway" });
    await add(order.id, "Nasi Lemak");
    expect(missingFields(await getOrder(ctx, order.id), extras).map((f) => f.id)).toEqual([
      "drive:plate",
    ]);

    await expect(
      setOrderFields(ctx, staffId, order.id, [{ field: pager, value: "12a" }], "en"),
    ).rejects.toThrow(OrderFieldError);
    const filled = await setOrderFields(
      ctx,
      staffId,
      order.id,
      [
        { field: plate, value: " wxy 1234 " },
        { field: pager, value: "7" },
      ],
      "ms",
    );
    expect(filled.fields).toEqual([
      {
        fieldId: "drive:plate",
        label: "No. plat",
        value: "wxy 1234",
        receipt: true,
        kitchen: false,
      },
      { fieldId: "drive:pager", label: "Pager", value: "7", receipt: false, kitchen: true },
    ]);
    expect(missingFields(filled, extras)).toEqual([]);
    const events = (await ctx.events.forOrder(order.id)).length;
    await setOrderFields(ctx, staffId, order.id, [{ field: plate, value: "wxy 1234" }], "ms");
    expect((await ctx.events.forOrder(order.id)).length).toBe(events); // nothing changed
    const cleared = await setOrderFields(
      ctx,
      staffId,
      order.id,
      [{ field: pager, value: "" }],
      "en",
    );
    expect(cleared.fields?.map((f) => f.fieldId)).toEqual(["drive:plate"]);

    const paid = await pay(ctx, staffId, order.id, {
      method: "ewallet",
      reference: "GP-123",
      tender: { id: "grab:grabpay", name: "GrabPay" },
    });
    expect(paid.closed).toBe(true);
    expect(paid.order.payments[0]).toMatchObject({
      method: "ewallet",
      reference: "GP-123",
      tender: { id: "grab:grabpay", name: "GrabPay" },
    });
    // A dine-in order doesn't need the takeaway-only plate.
    const dineIn = await openOrder(ctx, staffId, { channel: "dine_in" });
    expect(missingFields(dineIn, extras)).toEqual([]);
  });
});

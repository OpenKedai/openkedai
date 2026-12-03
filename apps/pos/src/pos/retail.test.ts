import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cashDue, gs1CheckDigit, orderBill, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import vectors from "@openkedai/country-my/vectors.json";
import {
  createStaff,
  findStaffByPin,
  getOutlet,
  loadCatalog,
  type Product,
  saveProduct,
  setLocalSetting,
  updateOutlet,
} from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearCodeConflicts, codeConflictNotices } from "./code-conflicts";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { addItem, getOrder, openOrderWithItem, pay } from "./orders";
import { mayEnterPrice, PriceEntryNotAllowedError, PriceRequiredError } from "./price-entry";
import { unsentKitchenLines } from "./printing";
import {
  deviceRegisterMode,
  effectiveRegisterMode,
  loadRegisterInfo,
  registerModeOf,
  setDeviceRegisterMode,
  setOutletRegisterMode,
} from "./register-mode";
import {
  addCustomLine,
  addScannedProduct,
  customLineName,
  openOrderWithCustomLine,
  openRetailOrder,
  RETAIL_OPENING,
  registerOpening,
} from "./retail-orders";
import { scanCode } from "./scan";
import { buildProductIndex } from "./search";
import { setUp } from "./setup";
import { currentShift, openShift } from "./shifts";

const dir = mkdtempSync(join(tmpdir(), "openkedai-retail-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let file = 0;
let open: OpenDatabase;
let ctx: PosContext;
let ownerId: string;
const clock = () => new Date("2026-12-01T04:30:00Z");
const NAME = "Custom amount";
/** The retail sample goods' codes (`seedSampleMenu(…, "retail")`), in menu order. */
const SAMPLE_BARCODES = [
  "0400000000015",
  "0400000000022",
  "0400000000039",
  "0400000000046",
] as const;
/** `orderBill` lists taxes as the lines bring them; the vectors in the pack's order. */
const byCode = (taxes: { code: string; taxableAmount: number; tax: number }[]) =>
  taxes
    .map(({ code, taxableAmount, tax }) => ({ code, taxableAmount, tax }))
    .sort((a, b) => a.code.localeCompare(b.code));

async function start(kind: "retail" | "restaurant" = "retail") {
  open = await openDatabase(join(dir, `retail-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Kedai Runcit Ah Seng",
    ownerName: "Ah Seng",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: true,
    kind,
  });
  const loaded = await loadPosContext(open.db, open.events, malaysia, clock);
  if (!loaded) throw new Error("not set up");
  ctx = loaded;
  ownerId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  if (!(await currentShift(ctx))) await openShift(ctx, ownerId, sen(20000));
}

async function catalog() {
  return loadCatalog(ctx.db, scopeOf(ctx));
}

async function product(name: string): Promise<Product> {
  const found = (await catalog()).products.find((p) => p.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
}

async function cashier(role: "cashier" | "manager" = "cashier") {
  const pin = role === "cashier" ? "5555" : "6666";
  const member = await createStaff(ctx.db, scopeOf(ctx), { name: role, role, pin });
  return member.id;
}

async function scan(code: string, orderId: string | null) {
  const order = orderId ? await getOrder(ctx, orderId) : null;
  const current = await catalog();
  return scanCode(ctx, ownerId, {
    index: buildProductIndex(current.products),
    order,
    code,
    opening: RETAIL_OPENING,
    groups: current.modifierGroups,
  });
}

afterEach(() => open?.close());

describe("register mode", () => {
  beforeEach(() => start());

  it("follows the outlet unless the device forces one", async () => {
    expect(await deviceRegisterMode(ctx)).toBe("outlet");
    expect(await registerModeOf(ctx)).toBe("retail");
    await setDeviceRegisterMode(ctx, "restaurant");
    expect(await registerModeOf(ctx)).toBe("restaurant");
    await setDeviceRegisterMode(ctx, "outlet");
    await setOutletRegisterMode(ctx, "restaurant");
    expect(await registerModeOf(ctx)).toBe("restaurant");
    expect(effectiveRegisterMode({ registerMode: "restaurant" }, "retail")).toBe("retail");
    const base = { retail: false, pendingTable: null, channel: "dine_in" as const, table: "5" };
    expect(registerOpening({ ...base, retail: true })).toEqual({ channel: "retail" });
    expect(registerOpening(base)).toEqual({ channel: "dine_in", tableNumber: "5" });
    expect(registerOpening({ ...base, channel: "takeaway" })).toEqual({
      channel: "takeaway",
      tableNumber: "",
    });
    expect(registerOpening({ ...base, pendingTable: { tableId: "t1", name: "Patio 2" } })).toEqual({
      channel: "dine_in",
      tableNumber: "Patio 2",
      tableId: "t1",
    });
    await updateOutlet(ctx.db, ctx.outletId, { openPriceRole: "owner" });
    expect(await loadRegisterInfo(ctx)).toEqual({
      mode: "restaurant",
      openPriceRole: "owner",
      scaleRules: [],
      warnOutOfStock: true,
      stockRole: "manager",
    });
  });

  it("sets a shop up with inclusive prices and goods with barcodes, no kitchen, no service charge", async () => {
    const outlet = await getOutlet(ctx.db, ctx.outletId);
    expect(outlet).toMatchObject({ registerMode: "retail", pricing: "inclusive" });
    const goods = (await catalog()).products;
    expect(goods.flatMap((p) => p.barcodes)).toEqual([...SAMPLE_BARCODES]);
    expect(goods.every((p) => p.taxCode === "NT" && !p.sendToKitchen && !p.serviceCharge)).toBe(
      true,
    );
    const opened = await openRetailOrder(ctx, ownerId);
    expect(opened).toMatchObject({ channel: "retail", pricing: "inclusive" });
    expect(opened.tableNumber).toBeUndefined();
  });
});

describe("prices entered at the till", () => {
  beforeEach(() => start());

  it("records an open price as entered, and refuses none, zero or a price on another item", async () => {
    const veg = await product("Sayur-sayuran");
    const water = await product("Air Mineral 500ml");
    const choice = { product: veg, modifiers: [], quantity: 1 };
    await expect(openOrderWithItem(ctx, ownerId, RETAIL_OPENING, choice)).rejects.toThrow(
      PriceRequiredError,
    );
    await expect(
      openOrderWithItem(ctx, ownerId, RETAIL_OPENING, { ...choice, price: sen(0) }),
    ).rejects.toThrow(PriceRequiredError);
    // Refused before opening: no empty order is left behind.
    expect(await ctx.events.openOrderIds()).toEqual([]);
    const order = await openOrderWithItem(ctx, ownerId, RETAIL_OPENING, {
      ...choice,
      price: sen(1290),
    });
    expect(order.lines[0]).toMatchObject({ unitPrice: 1290, priceEntered: true, name: veg.name });
    await expect(
      addItem(ctx, ownerId, order.id, {
        product: water,
        modifiers: [],
        quantity: 1,
        price: sen(1),
      }),
    ).rejects.toThrow(/open-price/);
    const plain = await addItem(ctx, ownerId, order.id, {
      product: water,
      modifiers: [],
      quantity: 1,
    });
    expect(plain.lines[1]?.priceEntered).toBeUndefined();
  });

  it("lets the roles the outlet allows enter prices", async () => {
    expect(mayEnterPrice({ openPriceRole: "cashier" }, { role: "cashier" })).toBe(true);
    expect(mayEnterPrice({ openPriceRole: "manager" }, { role: "cashier" })).toBe(false);
    expect(mayEnterPrice({ openPriceRole: "manager" }, { role: "owner" })).toBe(true);
    expect(mayEnterPrice({ openPriceRole: "owner" }, { role: "manager" })).toBe(false);

    const cashierId = await cashier();
    const managerId = await cashier("manager");
    const veg = await product("Sayur-sayuran");
    const line = { defaultName: NAME, amount: sen(500), taxCode: "NT" };
    const choice = { product: veg, modifiers: [], quantity: 1, price: sen(500) };
    // Cashiers may by default.
    const order = await openOrderWithItem(ctx, cashierId, RETAIL_OPENING, choice);
    await addCustomLine(ctx, cashierId, order.id, line);

    await updateOutlet(ctx.db, ctx.outletId, { openPriceRole: "manager" });
    await expect(addItem(ctx, cashierId, order.id, choice)).rejects.toThrow(
      PriceEntryNotAllowedError,
    );
    await expect(addCustomLine(ctx, cashierId, order.id, line)).rejects.toThrow(
      PriceEntryNotAllowedError,
    );
    await expect(openOrderWithCustomLine(ctx, cashierId, RETAIL_OPENING, line)).rejects.toThrow(
      PriceEntryNotAllowedError,
    );
    expect(await ctx.events.openOrderIds()).toEqual([order.id]);
    await addItem(ctx, managerId, order.id, choice);
    expect((await getOrder(ctx, order.id)).lines).toHaveLength(3);
  });

  it("adds a custom amount with its own tax code, name and no kitchen ticket", async () => {
    const order = await openOrderWithCustomLine(ctx, ownerId, RETAIL_OPENING, {
      name: "  Sarung  ",
      defaultName: NAME,
      amount: sen(1000),
      taxCode: "SR8",
    });
    const [line] = order.lines;
    expect(line).toMatchObject({
      productId: "custom",
      name: "Sarung",
      unitPrice: 1000,
      quantity: 1,
      modifiers: [],
      priceEntered: true,
      serviceCharge: false,
      tax: { code: "SR8", rateBasisPoints: 800 },
    });
    expect(customLineName({ name: " ", defaultName: NAME })).toBe(NAME);
    expect(customLineName({ name: "x".repeat(120), defaultName: NAME })).toHaveLength(100);
    expect(await unsentKitchenLines(ctx, order)).toEqual([]);
    await expect(
      addCustomLine(ctx, ownerId, order.id, { defaultName: NAME, amount: sen(1), taxCode: "XX" }),
    ).rejects.toThrow(/not in the/);
    await expect(
      addCustomLine(ctx, ownerId, order.id, {
        defaultName: NAME,
        amount: sen(100),
        taxCode: "NT",
        quantity: 0,
      }),
    ).rejects.toThrow(RangeError);
  });

  it("gives a custom line service charge on a restaurant register, as a new product there", async () => {
    await setDeviceRegisterMode(ctx, "restaurant");
    const order = await openOrderWithCustomLine(
      ctx,
      ownerId,
      { channel: "dine_in" },
      {
        defaultName: NAME,
        amount: sen(300),
        taxCode: "NT",
      },
    );
    expect(order.lines[0]?.serviceCharge).toBe(true);
  });
});

describe("scanning", () => {
  beforeEach(() => start());

  it("adds a scanned item, one more on the same line when scanned again, and says when unknown", async () => {
    const first = await scan(SAMPLE_BARCODES[0], null);
    if (first.kind !== "added") throw new Error(first.kind);
    expect(first.opened).toBe(true);
    expect(first.order).toMatchObject({ channel: "retail" });
    const again = await scan(` ${SAMPLE_BARCODES[0]} `, first.order.id);
    if (again.kind !== "added") throw new Error(again.kind);
    expect(again.order.lines).toHaveLength(1);
    expect(again.order.lines[0]?.quantity).toBe(2);
    // A UPC-A finds the EAN-13 stored with a leading zero; a SKU finds its product.
    expect((await scan(SAMPLE_BARCODES[1].slice(1), first.order.id)).kind).toBe("added");
    const bySku = await scan("bsk-klp", first.order.id);
    if (bySku.kind !== "added") throw new Error(bySku.kind);
    expect(bySku.order.lines.map((l) => [l.name, l.quantity])).toEqual([
      ["Air Mineral 500ml", 2],
      ["Biskut Kelapa", 2],
    ]);
    expect(await scan("4006381333931", first.order.id)).toEqual({
      kind: "unknown",
      code: "4006381333931",
    });
    expect(await scan("4006381333932", first.order.id)).toEqual({
      kind: "invalid",
      code: "4006381333932",
      reason: "checkDigit",
    });
    expect((await scan("unknown-sku", first.order.id)).kind).toBe("unknown");
  });

  it("starts a new line once the last one has something of its own, and asks open prices", async () => {
    const water = await product("Air Mineral 500ml");
    const groups = (await catalog()).modifierGroups;
    const first = await addScannedProduct(ctx, ownerId, null, water, RETAIL_OPENING, groups);
    if (first.kind !== "added") throw new Error(first.kind);
    const order = await addItem(ctx, ownerId, first.order.id, {
      product: water,
      modifiers: [],
      quantity: 1,
      note: "chilled",
    });
    const next = await addScannedProduct(ctx, ownerId, order, water, RETAIL_OPENING, groups);
    if (next.kind !== "added") throw new Error(next.kind);
    expect(next.order.lines.map((l) => l.quantity)).toEqual([1, 1, 1]);
    const veg = await product("Sayur-sayuran");
    expect(await addScannedProduct(ctx, ownerId, null, veg, RETAIL_OPENING, groups)).toEqual({
      kind: "askPrice",
      product: veg,
      quantity: 1,
    });
    const choose = { ...water, modifierGroupIds: ["g1"] };
    expect(
      (
        await addScannedProduct(ctx, ownerId, null, choose, RETAIL_OPENING, [
          { id: "g1", minSelect: 1 },
        ])
      ).kind,
    ).toBe("choose");
  });
});

describe("the retail vectors rung up through the POS", () => {
  beforeEach(() => start());

  const expected = (id: string) => {
    const vector = vectors.bills.find((bill) => bill.id === id);
    if (!vector) throw new Error(`no vector ${id}`);
    return vector.expected;
  };

  it("R1: 20 items not taxable, an open price and a custom amount, paid in cash", async () => {
    const noodles = `955555555555${gs1CheckDigit("955555555555")}`;
    await saveProduct(ctx.db, scopeOf(ctx), {
      categoryId: null,
      name: "Instant noodles",
      price: 399,
      taxCode: "NT",
      serviceCharge: false,
      sendToKitchen: false,
      barcodes: [noodles],
    });
    let orderId: string | null = null;
    for (let i = 0; i < 12; i++) {
      const result = await scan(SAMPLE_BARCODES[0], orderId);
      if (result.kind !== "added") throw new Error(result.kind);
      orderId = result.order.id;
    }
    if (!orderId) throw new Error("no order");
    for (let i = 0; i < 5; i++) await scan(SAMPLE_BARCODES[1], orderId);
    await addItem(ctx, ownerId, orderId, {
      product: await product("Sayur-sayuran"),
      modifiers: [],
      quantity: 1,
      price: sen(1290),
    });
    await addCustomLine(ctx, ownerId, orderId, {
      defaultName: NAME,
      amount: sen(1000),
      taxCode: "NT",
    });
    await scan(noodles, orderId);
    const order = await getOrder(ctx, orderId);
    expect(order.lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(20);
    const want = expected("R1");
    const bill = orderBill(order);
    expect(bill).toMatchObject({
      itemsTotal: want.itemsTotal,
      discountTotal: want.discountTotal,
      subtotal: want.subtotal,
      serviceCharge: want.serviceCharge,
      taxTotal: want.taxTotal,
      total: want.total,
    });
    expect(byCode(bill.taxes)).toEqual(byCode(want.taxes));
    expect(cashDue(bill.total, { increment: malaysia.cashRounding.increment })).toMatchObject(
      want.cash,
    );
    const paid = await pay(ctx, ownerId, orderId, { method: "cash", tendered: sen(10000) });
    expect(paid).toMatchObject({ closed: true, change: 10000 - want.cash.due });
    expect(paid.order.payments[0]?.rounding).toBe(want.cash.rounding);
  });

  it("R2: bread not taxable, a custom amount and an open price at 8%, paid by card", async () => {
    const scope = scopeOf(ctx);
    const bread = await saveProduct(ctx.db, scope, {
      categoryId: null,
      name: "Bread",
      price: 650,
      taxCode: "NT",
      serviceCharge: false,
      sendToKitchen: false,
    });
    await saveProduct(ctx.db, scope, {
      categoryId: null,
      name: "Open price item",
      price: 0,
      taxCode: "SR8",
      serviceCharge: false,
      sendToKitchen: false,
      openPrice: true,
    });
    const breadProduct = (await catalog()).products.find((p) => p.id === bread);
    if (!breadProduct) throw new Error("no bread");
    const order = await openOrderWithItem(ctx, ownerId, RETAIL_OPENING, {
      product: breadProduct,
      modifiers: [],
      quantity: 2,
    });
    await addCustomLine(ctx, ownerId, order.id, {
      defaultName: NAME,
      amount: sen(1000),
      taxCode: "SR8",
    });
    const rung = await addItem(ctx, ownerId, order.id, {
      product: await product("Open price item"),
      modifiers: [],
      quantity: 1,
      price: sen(1499),
    });
    const want = expected("R2");
    const bill = orderBill(rung);
    expect(bill).toMatchObject({
      itemsTotal: want.itemsTotal,
      subtotal: want.subtotal,
      serviceCharge: want.serviceCharge,
      taxTotal: want.taxTotal,
      total: want.total,
    });
    expect(byCode(bill.taxes)).toEqual(byCode(want.taxes));
    const paid = await pay(ctx, ownerId, order.id, { method: "card" });
    expect(paid.order.payments[0]?.amount).toBe(want.card.due);
  });
});

describe("code conflicts", () => {
  beforeEach(() => start());

  it("names the item each lost code went to, until cleared", async () => {
    expect(await codeConflictNotices(ctx, (await catalog()).products)).toEqual([]);
    await setLocalSetting(
      ctx.db,
      "catalog.code_conflicts",
      JSON.stringify([`${ctx.outletId}:${SAMPLE_BARCODES[0]}`, `${ctx.outletId}:9999`, 7]),
    );
    expect(await codeConflictNotices(ctx, (await catalog()).products)).toEqual([
      { code: SAMPLE_BARCODES[0], productName: "Air Mineral 500ml" },
      { code: "9999", productName: null },
    ]);
    await clearCodeConflicts(ctx);
    expect(await codeConflictNotices(ctx, [])).toEqual([]);
    await setLocalSetting(ctx.db, "catalog.code_conflicts", "{broken");
    expect(await codeConflictNotices(ctx, [])).toEqual([]);
    await setLocalSetting(ctx.db, "catalog.code_conflicts", "{}");
    expect(await codeConflictNotices(ctx, [])).toEqual([]);
  });
});

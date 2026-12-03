import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildReceipt, orderBill, orderParts, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog, saveArea, savePrinter, saveTable } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { describe as decode, PROFILE_80MM } from "@openkedai/escpos";
import { createTranslator } from "@openkedai/i18n";
import type { PrinterConnection, PrinterTransport } from "@openkedai/printer";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentOutlet, loadPosContext, type PosContext, scopeOf } from "./context";
import { cancelOrder, mergeOrders, moveItems, moveItemsToNewOrder, moveToTable } from "./moves";
import { addItem, getOrder, listOpenOrders, openOrder, pay } from "./orders";
import {
  createPrintQueue,
  type Printing,
  printBill,
  printMovedToKitchen,
  sendToKitchen,
} from "./printing";
import { recentReceipts, refundOrder } from "./refunds";
import { setUp } from "./setup";
import { closeShift, currentShift, openShift, reportFor } from "./shifts";
import {
  amountSplit,
  equalSplit,
  itemsSplit,
  SplitError,
  seatSplit,
  splitBill,
  unsplitBill,
} from "./split";
import { floorState, freeTable, minutesSince } from "./tables";

const dir = mkdtempSync(join(tmpdir(), "openkedai-tables-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

class FakeTransport implements PrinterTransport {
  jobs: string[] = [];
  supports(kind: PrinterConnection["kind"]) {
    return kind === "network";
  }
  async send(_: PrinterConnection, bytes: Uint8Array) {
    this.jobs.push(decode(bytes));
  }
}

let open: OpenDatabase;
let ctx: PosContext;
let staffId: string;
let file = 0;
let now = new Date("2026-10-28T04:00:00Z"); // 12:00 in Kuala Lumpur

beforeEach(async () => {
  now = new Date("2026-10-28T04:00:00Z");
  open = await openDatabase(join(dir, `tables-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Kedai Kopi Aminah",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: true,
  });
  ctx = (await loadPosContext(open.db, open.events, malaysia, () => now)) as PosContext;
  staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  await openShift(ctx, staffId, sen(20000));
});
afterEach(() => open.close());

async function order(names: string[], table?: { tableId?: string; tableNumber?: string }) {
  const opened = await openOrder(ctx, staffId, { channel: "dine_in", ...table });
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  for (const name of names) {
    const product = catalog.products.find((p) => p.name === name);
    if (!product) throw new Error(name);
    await addItem(ctx, staffId, opened.id, { product, modifiers: [], quantity: 1 });
  }
  return getOrder(ctx, opened.id);
}

describe("split bills", () => {
  it("pays each part on its own, rounds only cash parts, and numbers their receipts", async () => {
    // V1: RM18.68 for the table, split three ways: 6.23 + 6.23 + 6.22.
    const v1 = await order(["Nasi Lemak", "Teh Tarik"], { tableNumber: "5" });
    expect(orderBill(v1).total).toBe(1868);
    const split = await splitBill(ctx, staffId, v1.id, equalSplit(3));
    const [a, b, c] = orderParts(split);
    expect([a?.total, b?.total, c?.total]).toEqual([623, 623, 622]);

    await expect(pay(ctx, staffId, v1.id, { method: "card" })).rejects.toThrow(/part/);
    const first = await pay(
      ctx,
      staffId,
      v1.id,
      { method: "cash", tendered: sen(1000) },
      a?.partId,
    );
    expect(first).toMatchObject({ change: 375, closed: false, partClosed: a?.partId });
    const second = await pay(ctx, staffId, v1.id, { method: "card" }, b?.partId);
    expect(second.closed).toBe(false);
    await expect(pay(ctx, staffId, v1.id, { method: "card" }, b?.partId)).rejects.toThrow(
      /Nothing/,
    );
    const last = await pay(ctx, staffId, v1.id, { method: "cash", tendered: sen(620) }, c?.partId);
    expect(last.closed).toBe(true);

    const paid = last.order;
    expect(paid.payments.map((payment) => [payment.amount, payment.rounding])).toEqual([
      [625, 2],
      [623, 0],
      [620, -2],
    ]);
    const outlet = await currentOutlet(ctx);
    const numbers = orderParts(paid).map(
      (part) =>
        buildReceipt(paid, outlet, new Map(), undefined, { partId: part.partId }).receiptNumber,
    );
    expect(numbers).toEqual(["K1-T1-0001/1", "K1-T1-0001/2", "K1-T1-0001/3"]);
    expect(paid.closed?.receiptNumber).toBe("K1-T1-0001");

    // The Z-report counts the order once, with every part's payment and the cash rounding.
    const shift = await currentShift(ctx);
    const report = await reportFor(ctx, shift?.id ?? "");
    expect(report.sales).toMatchObject({ orders: 1, total: 1868 });
    expect(report.tenders).toEqual([
      { method: "cash", count: 2, amount: 1245 },
      { method: "card", count: 1, amount: 623 },
    ]);
    expect(report.rounding).toBe(0);
    await closeShift(ctx, staffId, sen(21245));
  });

  it("splits by amount, by items and by seat, and undoes a split while nothing is paid", async () => {
    const meal = await order(["Nasi Lemak", "Teh Tarik", "Roti Canai"]);
    const [nasi, teh, roti] = meal.lines;
    const byAmount = await splitBill(ctx, staffId, meal.id, amountSplit([sen(1000)]));
    expect(orderParts(byAmount).map((part) => part.total)).toEqual([
      1000,
      orderBill(meal).total - 1000,
    ]);

    const assignment = new Map<string, number[] | "shared">([
      [nasi?.lineId ?? "", [0]],
      [teh?.lineId ?? "", [1]],
      [roti?.lineId ?? "", "shared"],
    ]);
    const byItems = await splitBill(ctx, staffId, meal.id, itemsSplit(meal, assignment, 2));
    expect(orderParts(byItems).map((part) => part.lines.length)).toEqual([2, 2]);
    await expect(
      splitBill(ctx, staffId, meal.id, itemsSplit(meal, new Map([[nasi?.lineId ?? "", [0]]]), 2)),
    ).rejects.toBeInstanceOf(SplitError);

    // No seats yet: nothing to split by seat.
    expect(seatSplit(meal)).toBeNull();
    expect((await unsplitBill(ctx, staffId, meal.id)).split).toBeUndefined();
  });
});

describe("moving items and tables", () => {
  it("moves units to another order, merges tables and cancels an empty order", async () => {
    const five = await order(["Nasi Lemak", "Teh Tarik"], { tableNumber: "5" });
    const eight = await order(["Roti Canai"], { tableNumber: "8" });
    const [, teh] = five.lines;
    const moved = await moveItems(ctx, staffId, five.id, eight.id, [
      { lineId: teh?.lineId ?? "", quantity: 1 },
    ]);
    expect(moved.from.lines[1]?.moved).toMatchObject({ toOrderId: eight.id });
    expect(moved.to.lines.map((line) => line.name)).toEqual(["Roti Canai", "Teh Tarik"]);
    expect(orderBill(moved.from).total + orderBill(moved.to).total).toBe(
      orderBill(five).total + orderBill(eight).total - 1, // each bill rounds its own SST and service
    );

    const merged = await mergeOrders(ctx, staffId, eight.id, five.id);
    expect(merged.lines.filter((line) => !line.moved).map((line) => line.name)).toEqual([
      "Roti Canai",
      "Teh Tarik",
      "Nasi Lemak",
    ]);
    expect((await getOrder(ctx, five.id)).status).toBe("cancelled");
    expect((await listOpenOrders(ctx)).map((open) => open.id)).toEqual([eight.id]);

    const split = await moveItemsToNewOrder(ctx, staffId, eight.id, [
      { lineId: merged.lines[0]?.lineId ?? "", quantity: 1 },
    ]);
    expect(split.to.lines.map((line) => line.name)).toEqual(["Roti Canai"]);
    const empty = await order([]);
    expect((await cancelOrder(ctx, staffId, empty.id, "Opened by mistake")).status).toBe(
      "cancelled",
    );
    await expect(cancelOrder(ctx, staffId, eight.id, "x")).rejects.toThrow(/empty/);
    await expect(moveItems(ctx, staffId, eight.id, eight.id, [])).rejects.toThrow(/another/);
  });

  it("tells the kitchen where moved items went", async () => {
    const transport = new FakeTransport();
    const printing: Printing = {
      queue: createPrintQueue(ctx, transport),
      t: createTranslator("en"),
    };
    await savePrinter(
      ctx.db,
      { ...scopeOf(ctx), deviceId: ctx.deviceId },
      {
        name: "Kitchen",
        connection: { kind: "network", host: "10.0.0.11", port: 9100 },
        profile: PROFILE_80MM,
        roles: ["kitchen"],
        enabled: true,
      },
    );
    const five = await order(["Nasi Lemak"], { tableNumber: "5" });
    await sendToKitchen(ctx, printing, staffId, five.id);
    const eight = await order([], { tableNumber: "8" });
    const { from, to } = await moveItems(ctx, staffId, five.id, eight.id, [
      { lineId: five.lines[0]?.lineId ?? "", quantity: 1 },
    ]);
    await printMovedToKitchen(ctx, printing, from, to);
    await printing.queue.idle();
    expect(transport.jobs).toHaveLength(2);
    expect(transport.jobs[1]).toContain("MOVED FROM Table 5");
    expect(transport.jobs[1]).toContain("Table 8");
    // Already sent: no new ticket for the moved line.
    expect(await sendToKitchen(ctx, printing, staffId, eight.id)).toBe(0);
  });
});

describe("floor plan", () => {
  it("shows each table free, ordering, bill printed and paid, then free again", async () => {
    const transport = new FakeTransport();
    const printing: Printing = {
      queue: createPrintQueue(ctx, transport),
      t: createTranslator("en"),
    };
    await savePrinter(
      ctx.db,
      { ...scopeOf(ctx), deviceId: ctx.deviceId },
      {
        name: "Counter",
        connection: { kind: "network", host: "10.0.0.10", port: 9100 },
        profile: PROFILE_80MM,
        roles: ["receipt"],
        enabled: true,
      },
    );
    const indoor = await saveArea(ctx.db, scopeOf(ctx), { name: "Indoor" });
    const t5 = await saveTable(ctx.db, scopeOf(ctx), { areaId: indoor, name: "5" });
    await saveTable(ctx.db, scopeOf(ctx), { areaId: indoor, name: "6" });
    const status = async () =>
      Object.fromEntries(
        (await floorState(ctx)).tables.map((state) => [state.table.name, state.status]),
      );
    expect(await status()).toEqual({ "5": "free", "6": "free" });

    const meal = await order(["Nasi Lemak", "Teh Tarik"], { tableId: t5, tableNumber: "5" });
    // An order on a typed table name counts too.
    await order(["Kopi O"], { tableNumber: "6" });
    expect(await status()).toEqual({ "5": "ordering", "6": "ordering" });
    now = new Date("2026-10-28T04:25:00Z");
    const five = (await floorState(ctx)).tables[0];
    expect(minutesSince(ctx, five?.since ?? "")).toBe(25);
    expect(five?.total).toBe(1868);

    await splitBill(ctx, staffId, meal.id, equalSplit(2));
    expect(await printBill(ctx, printing, staffId, meal.id)).toBe(2);
    await printing.queue.idle();
    expect(transport.jobs[0]).toContain("BILL");
    expect(transport.jobs[0]).toContain("Part 1 of 2");
    expect(await status()).toMatchObject({ "5": "billPrinted" });

    const [a, b] = orderParts(await getOrder(ctx, meal.id));
    await pay(ctx, staffId, meal.id, { method: "card" }, a?.partId);
    await pay(ctx, staffId, meal.id, { method: "card" }, b?.partId);
    expect(await status()).toMatchObject({ "5": "paid" });
    const paidFive = (await floorState(ctx)).tables[0];
    if (!paidFive) throw new Error("no table");
    await freeTable(ctx, staffId, paidFive);
    expect(await status()).toMatchObject({ "5": "free" });

    // Moving the order on table 6 to table 5.
    const [six] = await listOpenOrders(ctx);
    await moveToTable(ctx, staffId, six?.id ?? "", { tableId: t5, tableNumber: "5" });
    expect(await status()).toEqual({ "5": "ordering", "6": "free" });
  });
});

describe("refunds", () => {
  it("refunds units of lines with their tax, rounds cash, and lists recent receipts", async () => {
    const meal = await order(["Nasi Lemak", "Teh Tarik"]);
    await pay(ctx, staffId, meal.id, { method: "card" });
    expect((await recentReceipts(ctx)).map((receipt) => receipt.id)).toEqual([meal.id]);

    const refunded = await refundOrder(ctx, staffId, meal.id, {
      lines: [{ lineId: meal.lines[1]?.lineId ?? "", quantity: 1 }],
      method: "cash",
      reason: "Too sweet",
    });
    // Teh tarik 3.20 + SST 0.19 + service 0.32 = 3.71, paid out as 3.70.
    expect(refunded.refunds[0]).toMatchObject({ amount: 370, rounding: -1, reason: "Too sweet" });
    expect(refunded.refunds[0]?.lines).toEqual([
      { lineId: meal.lines[1]?.lineId, quantity: 1, net: 320, tax: 19, serviceCharge: 32 },
    ]);
    await expect(
      refundOrder(ctx, staffId, meal.id, {
        lines: [{ lineId: meal.lines[1]?.lineId ?? "", quantity: 1 }],
        method: "card",
        reason: "Again",
      }),
    ).rejects.toThrow(RangeError);
    await expect(
      refundOrder(ctx, staffId, meal.id, { lines: [], method: "card", reason: "Nothing" }),
    ).rejects.toThrow(/Choose/);
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CUSTOM_PRODUCT_ID, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import {
  archive,
  findStaffByPin,
  loadCatalog,
  savePrinter,
  saveStation,
  schema,
  updateOutlet,
} from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { describe as decode, PROFILE_58MM, PROFILE_80MM } from "@openkedai/escpos";
import { createTranslator } from "@openkedai/i18n";
import type { PrinterConnection, PrinterTransport } from "@openkedai/printer";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { addItem, getOrder, openOrder, pay, voidItem } from "./orders";
import {
  autoPrintsReceipts,
  createPrintQueue,
  devicePrinters,
  type Printing,
  printPaidReceipt,
  printReceipt,
  printShiftReport,
  printTestPage,
  printVoidToKitchen,
  sendsToKitchen,
  sendToKitchen,
  setAutoPrintReceipts,
} from "./printing";
import { setUp } from "./setup";
import { closeShift, currentShift, openShift } from "./shifts";

const dir = mkdtempSync(join(tmpdir(), "openkedai-print-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

class FakeTransport implements PrinterTransport {
  jobs: { host: string; text: string }[] = [];
  offline = false;
  supports(kind: PrinterConnection["kind"]) {
    return kind === "network";
  }
  async send(connection: PrinterConnection, bytes: Uint8Array) {
    if (this.offline) throw new Error("offline");
    this.jobs.push({
      host: connection.kind === "network" ? connection.host : "",
      text: decode(bytes),
    });
  }
}

let open: OpenDatabase;
let ctx: PosContext;
let staffId: string;
let transport: FakeTransport;
let printing: Printing;
let file = 0;

beforeEach(async () => {
  open = await openDatabase(join(dir, `print-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Kedai Kopi Aminah",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: true,
  });
  ctx = (await loadPosContext(open.db, open.events, malaysia)) as PosContext;
  staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  await openShift(ctx, staffId, sen(20000));
  transport = new FakeTransport();
  printing = { queue: createPrintQueue(ctx, transport), t: createTranslator("en") };
});
afterEach(() => open.close());

async function sell(names: string[]) {
  const order = await openOrder(ctx, staffId, { channel: "dine_in", tableNumber: "12" });
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  for (const name of names) {
    const product = catalog.products.find((p) => p.name === name);
    if (!product) throw new Error(name);
    await addItem(ctx, staffId, order.id, { product, modifiers: [], quantity: 1 });
  }
  return order.id;
}

async function addPrinters() {
  const device = { ...scopeOf(ctx), deviceId: ctx.deviceId };
  await savePrinter(ctx.db, device, {
    name: "Counter",
    connection: { kind: "network", host: "10.0.0.10", port: 9100 },
    profile: PROFILE_80MM,
    roles: ["receipt"],
    enabled: true,
  });
  await savePrinter(ctx.db, device, {
    name: "Kitchen",
    connection: { kind: "network", host: "10.0.0.11", port: 9100 },
    profile: PROFILE_58MM,
    roles: ["kitchen"],
    enabled: true,
  });
}

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await printing.queue.idle();
};

describe("printing", () => {
  it("does nothing without printers", async () => {
    const orderId = await sell(["Nasi Lemak"]);
    expect(await printReceipt(ctx, printing, orderId)).toBe(0);
    expect(await sendToKitchen(ctx, printing, staffId, orderId)).toBe(0);
    expect(
      (await ctx.events.forOrder(orderId)).some((e) => e.type === "order.sent_to_kitchen"),
    ).toBe(false);
  });

  it("sends to a kitchen display without printers once the shop has a station (ADR 0026)", async () => {
    const orderId = await sell(["Nasi Lemak", "Canned drink"]);
    expect(await sendsToKitchen(ctx)).toBe(false);
    await saveStation(ctx.db, scopeOf(ctx), { name: "Grill", categoryIds: [] });
    expect(await sendsToKitchen(ctx)).toBe(true);
    expect(await sendToKitchen(ctx, printing, staffId, orderId)).toBe(1);
    const order = await getOrder(ctx, orderId);
    expect(order.lines.filter((line) => line.sentToKitchen).map((line) => line.name)).toEqual([
      "Nasi Lemak",
    ]);
    await settle();
    expect(transport.jobs).toEqual([]);

    // With a kitchen printer as well, the same send prints too.
    await addPrinters();
    const second = await sell(["Nasi Lemak"]);
    expect(await sendToKitchen(ctx, printing, staffId, second)).toBe(1);
    await settle();
    expect(transport.jobs.filter((job) => job.host === "10.0.0.11")).toHaveLength(1);
  });

  it("sends new kitchen items once, skips drinks sold as goods, and prints the receipt", async () => {
    await addPrinters();
    const orderId = await sell(["Nasi Lemak", "Teh Tarik", "Canned drink"]);
    expect(await sendToKitchen(ctx, printing, staffId, orderId)).toBe(2);
    expect(await sendToKitchen(ctx, printing, staffId, orderId)).toBe(0);

    await pay(ctx, staffId, orderId, { method: "card" });
    expect(await printReceipt(ctx, printing, orderId)).toBe(1);
    await settle();

    const kitchen = transport.jobs.filter((job) => job.host === "10.0.0.11");
    expect(kitchen).toHaveLength(1);
    expect(kitchen[0]?.text).toContain("Table 12");
    expect(kitchen[0]?.text).toContain("1 x Nasi Lemak");
    expect(kitchen[0]?.text).not.toContain("Canned drink");
    const receipt = transport.jobs.find((job) => job.host === "10.0.0.10");
    expect(receipt?.text).toContain("Receipt K1-T1-0001");
    // 18.60 of items + 1.86 service charge + SST 0.97 (SR6 on 16.10) + 0.20 (SR8 on 2.50)
    expect(receipt?.text).toContain("RM21.63");
  });

  it("never sends a custom amount line to the kitchen (ADR 0038)", async () => {
    await addPrinters();
    const orderId = await sell(["Nasi Lemak"]);
    const custom = ctx.createEvent(
      "order.item_added",
      {
        lineId: "custom-1",
        productId: CUSTOM_PRODUCT_ID,
        name: "Custom amount",
        unitPrice: sen(1000),
        quantity: 1,
        modifiers: [],
        tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
        serviceCharge: true,
        priceEntered: true,
      },
      { staffId, orderId },
    );
    await ctx.events.append([custom]);
    expect(await sendToKitchen(ctx, printing, staffId, orderId)).toBe(1);
    const order = await getOrder(ctx, orderId);
    expect(order.lines.find((line) => line.lineId === "custom-1")?.sentToKitchen).toBeUndefined();
    await settle();
    expect(transport.jobs.find((job) => job.host === "10.0.0.11")?.text).not.toContain("Custom");
  });

  it("still sends an item whose product was archived after it was ordered", async () => {
    // Taking an item off the menu mid-service doesn't cancel what guests already ordered.
    await addPrinters();
    const orderId = await sell(["Nasi Lemak", "Canned drink"]);
    const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
    const archived = catalog.products.filter((p) =>
      ["Nasi Lemak", "Canned drink"].includes(p.name),
    );
    await archive(
      ctx.db,
      scopeOf(ctx),
      schema.products,
      archived.map((p) => p.id),
    );
    expect(await sendToKitchen(ctx, printing, staffId, orderId)).toBeGreaterThan(0);
    await settle();
    const ticket = transport.jobs
      .filter((job) => job.host !== "10.0.0.10")
      .map((job) => job.text)
      .join("\n");
    expect(ticket).toContain("1 x Nasi Lemak");
    // An archived product's own "no kitchen" setting isn't read back (the catalog holds active
    // products only), so it goes too: a spare ticket rather than a missed dish.
    expect(ticket).toContain("1 x Canned drink");
  });

  it("prints receipts in the shop's languages and tickets in the kitchen's", async () => {
    await addPrinters();
    await updateOutlet(ctx.db, ctx.outletId, {
      receiptLanguage: "ms",
      receiptSecondLanguage: "en",
      kitchenLanguage: "zh-Hans",
    });
    const orderId = await sell(["Nasi Lemak"]);
    await sendToKitchen(ctx, printing, staffId, orderId);
    await pay(ctx, staffId, orderId, { method: "card" });
    await printReceipt(ctx, printing, orderId);
    await settle();
    const ms = createTranslator("ms");
    const receipt = transport.jobs.find((job) => job.host === "10.0.0.10");
    expect(receipt?.text).toContain(`${ms("cart.total")} / Total`);
    const kitchen = transport.jobs.find((job) => job.host === "10.0.0.11");
    // Chinese prints as an image by default, so the readable text is what's left.
    expect(kitchen?.text).toContain("[IMAGE");
  });

  it("prints the hub's plugin receipt blocks and payment names", async () => {
    await addPrinters();
    await updateOutlet(ctx.db, ctx.outletId, { receiptLanguage: "ms" });
    const orderId = await sell(["Nasi Lemak"]);
    await pay(ctx, staffId, orderId, {
      method: "ewallet",
      tender: { id: "grab:grabpay", name: "GrabPay" },
    });
    const withExtras = {
      ...printing,
      extras: () => ({
        tenders: [],
        orderFields: [],
        receiptBlocks: [
          {
            id: "s:survey",
            text: { en: "Rate us", ms: "Nilai kami" },
            qr: "https://x.my/{receiptNumber}",
          },
        ],
      }),
    };
    expect(await printReceipt(ctx, withExtras, orderId)).toBe(1);
    await settle();
    const receipt = transport.jobs.find((job) => job.host === "10.0.0.10");
    expect(receipt?.text).toContain("GrabPay");
    expect(receipt?.text).toContain("Nilai kami");
  });

  it("tells the kitchen about voids of items it already has", async () => {
    await addPrinters();
    const orderId = await sell(["Roti Canai"]);
    await sendToKitchen(ctx, printing, staffId, orderId);
    const lineId = (await getOrder(ctx, orderId)).lines[0]?.lineId ?? "";
    await voidItem(ctx, staffId, orderId, lineId, "Customer left");
    await printVoidToKitchen(ctx, printing, orderId, lineId);
    await settle();
    expect(
      transport.jobs.map((job) => job.text).some((text) => text.includes("VOID 1 x Roti Canai")),
    ).toBe(true);
  });

  it("never blocks checkout when a printer is offline", async () => {
    await addPrinters();
    transport.offline = true;
    const orderId = await sell(["Nasi Lemak"]);
    await sendToKitchen(ctx, printing, staffId, orderId);
    const paid = await pay(ctx, staffId, orderId, { method: "cash", tendered: sen(2000) });
    expect(paid.closed).toBe(true);
    await printReceipt(ctx, printing, orderId);
    await settle();
    expect(transport.jobs).toEqual([]);
  });

  it("prints the X-report during the shift and the Z-report after closing", async () => {
    const shift = await currentShift(ctx);
    if (!shift) throw new Error("no shift");
    expect(await printShiftReport(ctx, printing, shift.id)).toBe(0);

    await addPrinters();
    const orderId = await sell(["Nasi Lemak", "Teh Tarik"]);
    await pay(ctx, staffId, orderId, { method: "cash", tendered: sen(2000) });
    expect(await printShiftReport(ctx, printing, shift.id)).toBe(1);
    await closeShift(ctx, staffId, sen(21870));
    expect(await printShiftReport(ctx, printing, shift.id)).toBe(1);
    await settle();

    const [x, z] = transport.jobs.map((job) => job.text);
    expect(transport.jobs.every((job) => job.host === "10.0.0.10")).toBe(true);
    expect(x).toContain("X-REPORT");
    expect(x).toContain("Device Counter (T1)");
    expect(z).toContain("Z-REPORT");
    expect(z).toContain("RM18.68"); // V1's total
    expect(z).toContain("RM18.70"); // collected in cash, after rounding
    expect(z).toMatch(/Counted cash +218\.70/);
    expect(z).toMatch(/short \(-\) +0\.00/);
    const jobs = await printing.queue.recentJobs(10);
    expect(jobs.map((job) => [job.kind, job.label])).toContainEqual([
      "report",
      "Z-REPORT Shift #1",
    ]);
  });

  it("prints a paid order's receipt by itself, as after a sale or a recovered card payment", async () => {
    await addPrinters();
    const orderId = await sell(["Nasi Lemak"]);
    const part = await pay(ctx, staffId, orderId, { method: "cash", tendered: sen(500) });
    expect(part.closed).toBe(false);
    expect(await printPaidReceipt(ctx, printing, part)).toBe(0);

    const paid = await pay(ctx, staffId, orderId, { method: "cash", tendered: sen(5000) });
    expect(await printPaidReceipt(ctx, printing, paid)).toBe(1);
    await settle();
    expect(transport.jobs.map((job) => job.host)).toEqual(["10.0.0.10"]);

    await setAutoPrintReceipts(ctx, false);
    expect(await printPaidReceipt(ctx, printing, paid)).toBe(0);
  });

  it("prints a test page and remembers the auto-print setting", async () => {
    await addPrinters();
    const [counter] = await devicePrinters(ctx);
    if (!counter) throw new Error("no printer");
    await printTestPage(printing, counter);
    await settle();
    expect(transport.jobs[0]?.text).toContain("Test print");
    expect(await autoPrintsReceipts(ctx)).toBe(true);
    await setAutoPrintReceipts(ctx, false);
    expect(await autoPrintsReceipts(ctx)).toBe(false);
  });
});

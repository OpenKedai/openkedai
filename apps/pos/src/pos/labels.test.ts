import { receiptCodeFor, sen } from "@openkedai/core";
import { savePrinter, saveProduct, updateOutlet } from "@openkedai/db";
import {
  describe as describeBytes,
  type LabelData,
  labelJob,
  PROFILE_58MM,
} from "@openkedai/escpos";
import { createTranslator } from "@openkedai/i18n";
import type { PrinterConnection, PrinterTransport } from "@openkedai/printer";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scopeOf } from "./context";
import {
  LABELS_PER_JOB,
  labelData,
  labelJobs,
  labelOpening,
  printLabels,
  productsChangedSinceLabels,
} from "./labels";
import { getOrder, openOrderWithItem, pay } from "./orders";
import { createPrintQueue, type Printing, printReceipt } from "./printing";
import { setReceiptBarcode } from "./receipt-lookup";
import { setDeviceRegisterMode } from "./register-mode";
import { RETAIL_OPENING } from "./retail-orders";
import { type Shop, startShop } from "./till.testkit";

class FakeTransport implements PrinterTransport {
  jobs: string[] = [];
  supports(kind: PrinterConnection["kind"]) {
    return kind === "network";
  }
  async send(_connection: PrinterConnection, bytes: Uint8Array) {
    this.jobs.push(describeBytes(bytes));
  }
}

let shop: Shop;
let transport: FakeTransport;
let printing: Printing;
beforeEach(async () => {
  shop = await startShop();
  // Catalog rows carry the wall clock; the labels' time follows the context's.
  shop.clock.now = new Date();
  transport = new FakeTransport();
  printing = { queue: createPrintQueue(shop.ctx, transport), t: createTranslator("en") };
});
afterEach(() => shop.close());

async function printer() {
  const device = { ...scopeOf(shop.ctx), deviceId: shop.ctx.deviceId };
  return savePrinter(shop.ctx.db, device, {
    name: "Counter",
    connection: { kind: "network", host: "10.0.0.10", port: 9100 },
    profile: PROFILE_58MM,
    roles: ["receipt"],
    enabled: true,
  });
}

describe("label data", () => {
  it("prices for the register's channel, with the first code and the SKU", async () => {
    const water = await shop.product("Air Mineral 500ml");
    const veg = await shop.product("Sayur-sayuran");
    expect(await labelData(shop.ctx, [water, veg], 3, RETAIL_OPENING)).toEqual([
      {
        name: "Air Mineral 500ml",
        price: 180,
        taxIncluded: false,
        code: "0400000000015",
        sku: "AIR-500",
        copies: 3,
      },
      { name: "Sayur-sayuran", price: 0, taxIncluded: false, copies: 3 },
    ]);
  });

  it("adds tax to a price before tax", async () => {
    const water = await shop.product("Air Mineral 500ml");
    await updateOutlet(shop.ctx.db, shop.ctx.outletId, { pricing: "exclusive" });
    const taxed = { ...water, taxCode: "SR6" };
    const [label] = await labelData(shop.ctx, [taxed], 1, RETAIL_OPENING);
    expect(label).toMatchObject({ price: 191, taxIncluded: true });
  });

  it("prints an item sold by weight at its price per unit", async () => {
    const bananas = await shop.product("Bananas");
    const [label] = await labelData(shop.ctx, [bananas], 2, RETAIL_OPENING);
    expect(label).toMatchObject({ name: "Bananas", price: bananas.price, unit: "kg", copies: 2 });
    const bytes = describeBytes(
      labelJob([label as LabelData], {
        profile: PROFILE_58MM,
        t: createTranslator("en"),
        currency: shop.ctx.pack.currency,
      }),
    );
    expect(bytes).toContain("RM5.90 / kg");
  });

  it("prices on retail at a shop register and takeaway at a café's", async () => {
    expect(await labelOpening(shop.ctx)).toEqual(RETAIL_OPENING);
    await setDeviceRegisterMode(shop.ctx, "restaurant");
    expect(await labelOpening(shop.ctx)).toEqual({ channel: "takeaway" });
  });
});

describe("printing labels", () => {
  it("splits batches into jobs of at most 10 labels", () => {
    const label = { name: "A", price: sen(100), taxIncluded: false, copies: 7 };
    const jobs = labelJobs([label, { ...label, name: "B", copies: 15 }]);
    expect(LABELS_PER_JOB).toBe(10);
    expect(jobs.map((job) => job.map((entry) => [entry.name, entry.copies]))).toEqual([
      [
        ["A", 7],
        ["B", 3],
      ],
      [["B", 10]],
      [["B", 2]],
    ]);
  });

  it("queues the jobs on the printer and moves the labels' time on", async () => {
    const printerId = await printer();
    const water = await shop.product("Air Mineral 500ml");
    const sugar = await shop.product("Gula Pasir 1kg");
    const first = await productsChangedSinceLabels(shop.ctx);
    expect(first.since).toBeNull();
    // The shop's sample menu: five items by the piece and one sold by weight (Bananas).
    expect(first.products).toHaveLength(6);

    const jobs = await printLabels(shop.ctx, printing, {
      productIds: [water.id, sugar.id],
      copies: 6,
      printerId,
    });
    expect(jobs).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await printing.queue.idle();
    expect(transport.jobs).toHaveLength(2);
    expect(transport.jobs[0]).toContain("Air Mineral");
    expect(transport.jobs[0]).toContain("RM1.80");
    expect(transport.jobs[0]).toContain("[IMAGE 384x80]0400000000015");
    expect(transport.jobs[1]).toContain("Gula Pasir 1kg");

    const after = await productsChangedSinceLabels(shop.ctx);
    expect(after.since).not.toBeNull();
    expect(after.products).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await saveProduct(shop.ctx.db, scopeOf(shop.ctx), { ...water, price: 200 });
    expect((await productsChangedSinceLabels(shop.ctx)).products.map((p) => p.name)).toEqual([
      "Air Mineral 500ml",
    ]);
    await expect(
      printLabels(shop.ctx, printing, { productIds: [water.id], copies: 1, printerId: "nope" }),
    ).rejects.toThrow();
  });
});

describe("the receipt code on printed receipts", () => {
  it("prints after the tax summary unless turned off on this device", async () => {
    await printer();
    const water = await shop.product("Air Mineral 500ml");
    const order = await openOrderWithItem(shop.ctx, shop.owner.id, RETAIL_OPENING, {
      product: water,
      modifiers: [],
      quantity: 1,
    });
    await pay(shop.ctx, shop.owner.id, order.id, { method: "cash", tendered: sen(200) });
    const closed = await getOrder(shop.ctx, order.id);
    const code = receiptCodeFor("K1-T1-0001", closed.closed?.at ?? "");
    expect(code).not.toBeNull();
    await printReceipt(shop.ctx, printing, order.id);
    await setReceiptBarcode(shop.ctx, false);
    await printReceipt(shop.ctx, printing, order.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await printing.queue.idle();
    expect(transport.jobs[0]).toMatch(/\[ALIGN center\]\[IMAGE 384x64\]K1-T1-0001\n/);
    expect(transport.jobs[1]).not.toContain("[IMAGE 384x64]");
  });
});

/** Items sold by weight or length and scale labels on the hub and in the back office (ADR 0039). */
import { createHubClient } from "@openkedai/api-client";
import { type Event, type OrderEvent, orderBill, replayOrder, sen } from "@openkedai/core";
import { loadCatalog, seedSampleMenu } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { createEventFactory } from "@openkedai/events";
import { afterEach, describe, expect, it } from "vitest";
import { guestMenuItems, priceRequest } from "../guest/menu";
import { billView } from "../guest/views";
import { type Device, eventually, newDevice, startHub } from "../hub/hub.testkit";
import { browser, wizard } from "./backoffice.testkit";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

async function shop() {
  const h = await startHub();
  hubs.push(h);
  const owner = browser(h.url);
  expect((await owner.post("/api/setup", { ...wizard(), sampleMenu: false })).status).toBe(200);
  return { h, owner };
}

const prawns = (overrides: Record<string, unknown> = {}) => ({
  categoryId: null,
  name: "Prawns",
  price: 1290,
  taxCode: "NT",
  unit: "kg",
  tare: 15,
  scaleCode: 1234,
  ...overrides,
});

describe("weighed items in the back office", () => {
  it("saves a unit, tare and scale code, and refuses a taken code or an open price", async () => {
    const { owner } = await shop();
    const saved = await owner.post("/api/admin/products", prawns());
    expect(saved.status).toBe(200);
    const menu = (await owner.get("/api/admin/menu")).json;
    expect(menu.products[0]).toMatchObject({ unit: "kg", tare: 15, scaleCode: 1234 });
    expect(menu.duplicateScaleCodes).toEqual([]);

    const taken = await owner.post("/api/admin/products", prawns({ name: "Beef" }));
    expect(taken.status).toBe(409);
    expect(taken.json).toMatchObject({
      error: "Scale code 1234 already belongs to Prawns",
      conflict: { kind: "scaleCode", code: "1234", productId: saved.json.id },
    });

    const open = await owner.post("/api/admin/products", prawns({ scaleCode: 5, openPrice: true }));
    expect(open.status).toBe(400);
    expect(open.json.error).toBe("An item sold by weight or length can't be priced at the sale");
    // Open price on the stored weighed product, given alone, is refused too.
    const later = await owner.post("/api/admin/products", {
      id: saved.json.id,
      categoryId: null,
      name: "Prawns",
      price: 1290,
      taxCode: "NT",
      openPrice: true,
    });
    expect(later.status).toBe(400);
    // Left out, the measure stays.
    await owner.post("/api/admin/products", {
      id: saved.json.id,
      categoryId: null,
      name: "Udang",
      price: 1390,
      taxCode: "NT",
    });
    expect((await owner.get("/api/admin/menu")).json.products[0]).toMatchObject({
      name: "Udang",
      unit: "kg",
      tare: 15,
      scaleCode: 1234,
    });

    for (const bad of [{ unit: "g" }, { tare: -1 }, { scaleCode: 0 }, { scaleCode: 1_000_000 }]) {
      expect((await owner.post("/api/admin/products", prawns({ ...bad, name: "X" }))).status).toBe(
        400,
      );
    }
  });

  it("keeps the outlet's scale label rules, and refuses ones that can't be read", async () => {
    const { owner } = await shop();
    expect((await owner.get("/api/admin/outlet")).json.outlet.scaleBarcodes).toEqual([]);
    const rules = [
      { prefix: "21", embedded: "price", layout: "PPIIIIIVVVVVC", decimals: 2 },
      { prefix: "22", embedded: "weight", layout: "PPIIIIIVVVVVC", decimals: 3 },
    ];
    const patched = await owner.patch("/api/admin/outlet", { scaleBarcodes: rules });
    expect(patched.status).toBe(200);
    expect((await owner.get("/api/admin/outlet")).json.outlet.scaleBarcodes).toEqual(rules);

    const twice = await owner.patch("/api/admin/outlet", {
      scaleBarcodes: [rules[0], { ...rules[1], prefix: "21" }],
    });
    expect(twice.status).toBe(400);
    expect(twice.json).toMatchObject({
      problem: "duplicatePrefix",
      error: "Check the scale label rules: duplicatePrefix",
    });
    for (const bad of [
      { ...rules[0], prefix: "04" },
      { ...rules[0], layout: "PPIIIIIIIVVVC" },
      { ...rules[0], decimals: 3 },
    ]) {
      expect((await owner.patch("/api/admin/outlet", { scaleBarcodes: [bad] })).status).toBe(400);
    }
    expect((await owner.get("/api/admin/outlet")).json.outlet.scaleBarcodes).toEqual(rules);
  });
});

describe("a weighed sale through the hub", () => {
  it("syncs the product to a device, and the device's sale totals the same on the hub", async () => {
    const { h, owner } = await shop();
    await owner.post("/api/admin/products", prawns());
    await owner.patch("/api/admin/outlet", {
      scaleBarcodes: [{ prefix: "22", embedded: "weight", layout: "PPIIIIIVVVVVC", decimals: 3 }],
    });
    const pairing = await owner.post("/api/admin/pairing");
    const device = await newDevice();
    devices.push(device);
    device.connect(
      h.url,
      await createHubClient({ baseUrl: h.url }).pair({
        code: pairing.json.code,
        deviceName: "Till",
      }),
    );
    await device.engine.settled();
    const { products } = await loadCatalog(device.open.db, device.identity);
    expect(products[0]).toMatchObject({ unit: "kg", tare: 15, scaleCode: 1234 });

    // W1's prawns: 0.346 kg at RM12.90/kg, from a weight label, then paid.
    const { tenantId, outletId, deviceId } = device.identity;
    let seq = await device.open.events.lastDeviceSeq(deviceId);
    const create = createEventFactory({ tenantId, outletId, deviceId, nextDeviceSeq: () => ++seq });
    const meta = { staffId: "staff-1", orderId: "w1" };
    const events = [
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
        "order.item_added",
        {
          lineId: "l1",
          productId: products[0]?.id ?? "",
          name: "Prawns",
          unitPrice: sen(1290),
          quantity: 346,
          unit: "kg",
          scaleLabel: { code: "2201234003463", embedded: "weight" },
          modifiers: [],
          tax: { code: "NT", kind: "not_taxable", rateBasisPoints: 0 },
          serviceCharge: false,
        },
        meta,
      ),
      create(
        "order.payment_recorded",
        { paymentId: "p1", method: "card", amount: sen(446), rounding: sen(0) },
        meta,
      ),
      create("order.closed", { receiptNumber: "KL1-T1-0001" }, meta),
    ] as Event[];
    expect(events[1]?.schemaVersion).toBe(2);
    await device.open.events.append(events);
    const deviceTotal = orderBill(replayOrder(events as OrderEvent[]) ?? (null as never)).total;
    expect(deviceTotal).toBe(446);
    device.engine.kick();
    await eventually(async () => (await device.engine.pendingCount()) === 0);

    const date = events[0]?.occurredAt.slice(0, 10) as string;
    const report = (await owner.get(`/api/admin/reports/sales?from=${date}&to=${date}`)).json
      .report;
    expect(report.sales.total).toBe(deviceTotal);
    expect(report.items).toEqual([
      expect.objectContaining({ name: "Prawns", unit: "kg", quantity: 346, amount: 446 }),
    ]);
    const csv = (await owner.get(`/api/admin/export/lines.csv?from=${date}&to=${date}`)).text;
    const [header, row] = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(header).toContain(",quantity,unit,unit_price,");
    expect(row).toContain(",Prawns,,0.346,kg,12.90,4.46,0.00,4.46,NT,0.00");
  });
});

describe("weighed items and the guest page", () => {
  const catalog = async () => {
    const { db, close } = await openDatabase(":memory:");
    const scope = { tenantId: "t", outletId: "o" };
    await seedSampleMenu(db, scope, "retail");
    const loaded = await loadCatalog(db, scope);
    close();
    return loaded;
  };

  it("leaves them off the menu and refuses them when ordered", async () => {
    const loaded = await catalog();
    const bananas = loaded.products.find((p) => p.name === "Bananas");
    expect(bananas?.unit).toBe("kg");
    expect(guestMenuItems(loaded).products.map((p) => p.id)).not.toContain(bananas?.id);
    expect(
      priceRequest(loaded, {
        lines: [{ productId: bananas?.id ?? "", modifierIds: [], quantity: 1 }],
      }),
    ).toEqual({ problem: "server.guest.unavailable" });
  });

  it("shows a weighed line's unit on the running bill", () => {
    const create = createEventFactory({
      tenantId: "t",
      outletId: "o",
      deviceId: "d",
      nextDeviceSeq: (() => {
        let n = 0;
        return () => ++n;
      })(),
    });
    const meta = { staffId: "s", orderId: "o1" };
    const order = replayOrder([
      create(
        "order.opened",
        {
          channel: "dine_in",
          pricing: "exclusive",
          serviceChargeBasisPoints: 1000,
          serviceChargeBase: "before_tax",
        },
        meta,
      ),
      create(
        "order.item_added",
        {
          lineId: "l1",
          productId: "fish",
          name: "Ikan siakap",
          unitPrice: sen(6800),
          quantity: 850,
          unit: "kg",
          modifiers: [],
          tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
          serviceCharge: true,
        },
        meta,
      ),
    ] as OrderEvent[]);
    expect(billView(order ? [order] : [])).toEqual({
      lines: [{ name: "Ikan siakap", quantity: 850, unit: "kg", modifiers: [], amount: 5780 }],
      total: 6705,
    });
  });
});

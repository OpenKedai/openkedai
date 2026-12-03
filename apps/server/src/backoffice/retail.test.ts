import { createHubClient } from "@openkedai/api-client";
import { loadCatalog } from "@openkedai/db";
import { afterEach, describe, expect, it } from "vitest";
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

const item = (overrides: Record<string, unknown> = {}) => ({
  categoryId: null,
  name: "Milo 1kg",
  price: 2990,
  taxCode: "NT",
  ...overrides,
});

describe("product codes in the back office (ADR 0038)", () => {
  it("stores barcodes normalised and refuses bad or taken codes", async () => {
    const { owner } = await shop();
    const milo = await owner.post(
      "/api/admin/products",
      item({ sku: " milo-1kg ", barcodes: ["036000291452", " 4006381333931 "], openPrice: false }),
    );
    expect(milo.status).toBe(200);
    const menu = (await owner.get("/api/admin/menu")).json;
    expect(menu.products[0]).toMatchObject({
      sku: "milo-1kg",
      barcodes: ["0036000291452", "4006381333931"],
      openPrice: false,
    });

    const bad = await owner.post("/api/admin/products", item({ barcodes: ["4006381333932"] }));
    expect(bad.status).toBe(400);
    expect(bad.json).toMatchObject({
      error: "4006381333932 isn't a valid barcode",
      code: "4006381333932",
      reason: "checkDigit",
    });

    // The same label scanned as an EAN-13 is the same code.
    const taken = await owner.post(
      "/api/admin/products",
      item({ name: "Horlicks", barcodes: ["0036000291452"] }),
    );
    expect(taken.status).toBe(409);
    expect(taken.json).toMatchObject({
      error: "Barcode 0036000291452 already belongs to Milo 1kg",
      conflict: { kind: "barcode", code: "0036000291452", productId: milo.json.id },
    });

    const sku = await owner.post(
      "/api/admin/products",
      item({ name: "Horlicks", sku: "MILO-1KG" }),
    );
    expect(sku.status).toBe(409);
    expect(sku.json).toMatchObject({ conflict: { kind: "sku", productName: "Milo 1kg" } });

    // Saving the product itself again is no conflict; leaving codes out keeps them.
    const again = await owner.post(
      "/api/admin/products",
      item({ id: milo.json.id, name: "Milo 1 kg", sku: "MILO-1KG" }),
    );
    expect(again.status).toBe(200);
    const after = (await owner.get("/api/admin/menu")).json.products[0];
    expect(after).toMatchObject({ name: "Milo 1 kg", sku: "MILO-1KG" });
    expect(after.barcodes).toHaveLength(2);

    // An archived product frees its codes.
    await owner.delete(`/api/admin/products/${milo.json.id}`);
    expect(
      (
        await owner.post(
          "/api/admin/products",
          item({ name: "Horlicks", sku: "MILO-1KG", barcodes: ["036000291452"] }),
        )
      ).status,
    ).toBe(200);
  });

  it("refuses a product with the id reserved for custom amount lines", async () => {
    const { owner } = await shop();
    // Lines of a product with this id would be taken for custom amounts: never sent to the kitchen.
    const reserved = await owner.post("/api/admin/products", item({ id: "custom" }));
    expect(reserved.status).toBe(400);
    expect((await owner.get("/api/admin/menu")).json.products).toEqual([]);
  });

  it("gives new products the register's defaults, and the outlet takes retail settings", async () => {
    const { owner } = await shop();
    expect((await owner.get("/api/admin/menu")).json.productDefaults).toEqual({
      taxCode: "SR6",
      serviceCharge: true,
      sendToKitchen: true,
    });
    const patched = await owner.patch("/api/admin/outlet", {
      registerMode: "retail",
      openPriceRole: "manager",
      serviceChargeChannels: ["dine_in", "takeaway", "delivery", "retail"],
      channelPricing: { retail: "inclusive" },
    });
    expect(patched.status).toBe(200);
    expect(patched.json.outlet).toMatchObject({
      registerMode: "retail",
      openPriceRole: "manager",
      serviceChargeChannels: ["dine_in", "takeaway", "delivery", "retail"],
      channelPricing: { retail: "inclusive" },
    });
    const menu = (await owner.get("/api/admin/menu")).json;
    expect(menu.productDefaults).toEqual({
      taxCode: "NT",
      serviceCharge: false,
      sendToKitchen: false,
    });
    expect(menu.duplicateSkus).toEqual([]);
    const added = await owner.post("/api/admin/products", item({ name: "Gula 1kg" }));
    const gula = (await owner.get("/api/admin/menu")).json.products.find(
      (p: { id: string }) => p.id === added.json.id,
    );
    expect(gula).toMatchObject({ serviceCharge: false, sendToKitchen: false });
    expect((await owner.patch("/api/admin/outlet", { registerMode: "kiosk" })).status).toBe(400);
  });

  it("sends codes and open price to paired devices", async () => {
    const { h, owner } = await shop();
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
    await owner.post(
      "/api/admin/products",
      item({ sku: "M1", barcodes: ["4006381333931"], openPrice: true }),
    );
    await eventually(async () => {
      const { products } = await loadCatalog(device.open.db, device.identity);
      const [product] = products;
      return product?.sku === "M1" && product.openPrice && product.barcodes[0] === "4006381333931";
    });
  });
});

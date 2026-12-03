import { createHubClient } from "@openkedai/api-client";
import { gs1CheckDigit } from "@openkedai/core";
import { EMPTY_CATALOG_ROWS, loadCatalog, saveProduct } from "@openkedai/db";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, eventually, newDevice, startHub } from "./hub.testkit";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

const shop = { tenantId: "shop-a", outletId: "kl1" };
const code = "4006381333931";

/** A hub with the counter's shop on it, and a second till paired and in step. */
async function twoTills() {
  const h = await startHub();
  hubs.push(h);
  const counter = await newDevice({ shop });
  devices.push(counter);
  const client = createHubClient({ baseUrl: h.url });
  const credentials = await client.claim(await counter.claimRequest());
  counter.connect(h.url, credentials);
  await counter.engine.settled();
  const pairing = await createHubClient({
    baseUrl: h.url,
    token: credentials.deviceToken,
  }).createPairingCode();
  const till = await newDevice();
  devices.push(till);
  till.connect(h.url, await client.pair({ code: pairing.code, deviceName: "Till 2" }));
  await till.engine.settled();
  return { h, counter, till };
}

const product = (name: string) => ({ categoryId: null, name, price: 2990, taxCode: "NT" });

describe("a barcode two tills gave away while apart (ADR 0038)", () => {
  it("stays with the first product to reach the hub, and the other till is told", {
    timeout: 20_000,
  }, async () => {
    const { counter, till } = await twoTills();
    const milo = await saveProduct(counter.open.db, shop, {
      ...product("Milo 1kg"),
      barcodes: [code],
    });
    const horlicks = await saveProduct(till.open.db, shop, {
      ...product("Horlicks 1kg"),
      barcodes: [code],
    });
    counter.engine.kick();
    await counter.engine.settled();
    till.engine.kick();
    await till.engine.settled();

    await eventually(async () => {
      const codes = Object.fromEntries(
        (await loadCatalog(till.open.db, shop)).products.map((p) => [p.id, p.barcodes]),
      );
      return codes[milo]?.[0] === code && codes[horlicks]?.length === 0;
    });
    expect(await till.engine.codeConflicts()).toEqual([`kl1:${code}`]);
    expect(await counter.engine.codeConflicts()).toEqual([]);

    // A later sync with the hub's own row coming back doesn't clear or repeat it.
    till.engine.retryNow();
    await till.engine.settled();
    expect(await till.engine.codeConflicts()).toEqual([`kl1:${code}`]);
    await till.engine.clearCodeConflicts();
    expect(await till.engine.codeConflicts()).toEqual([]);
    expect(till.engine.status().lastCatalogApply?.products).toBeGreaterThanOrEqual(3);
  });
});

describe("moving a big shop to a hub", () => {
  it("fits a 10,000-product catalog with a SKU and a barcode each in the claim", {
    timeout: 60_000,
  }, async () => {
    const h = await startHub();
    hubs.push(h);
    const counter = await newDevice({ shop });
    devices.push(counter);
    const claim = await counter.claimRequest();
    const [first] = claim.catalog.products;
    if (!first) throw new Error("no product");
    const at = new Date().toISOString();
    const products = Array.from({ length: 9_999 }, (_, index) => ({
      ...first,
      id: `p-${String(index).padStart(5, "0")}-${"x".repeat(20)}`,
      name: `Product number ${index} with a fairly long name, 500 g`,
      sku: `SKU-${String(index).padStart(8, "0")}`,
      updatedAt: at,
    }));
    const barcodes = products.map((product, index) => {
      const digits = `0403${String(index).padStart(8, "0")}`;
      const code = `${digits}${gs1CheckDigit(digits)}`;
      return {
        id: `kl1:${code}`,
        ...shop,
        productId: product.id,
        code,
        version: 1,
        updatedAt: at,
        archivedAt: null,
      };
    });
    claim.catalog = { ...claim.catalog, products: [first, ...products], barcodes };
    const size = Buffer.byteLength(JSON.stringify(claim));
    expect(size).toBeLessThan(8 * 1024 * 1024);
    const credentials = await createHubClient({ baseUrl: h.url, timeoutMs: 30_000 }).claim(claim);
    const tenant = await h.tenants.get(credentials.tenantId);
    if (!tenant) throw new Error("no shop");
    const catalog = await loadCatalog(tenant.db, shop);
    expect(catalog.products).toHaveLength(10_000);
    expect(catalog.products.filter((p) => p.barcodes.length === 1)).toHaveLength(9_999);
    console.log(
      `claim with 10,000 products and codes: ${(size / 1024 / 1024).toFixed(2)} MB of JSON`,
    );
  });
});

describe("barcode rows a device pushes", () => {
  it("must belong to the shop, with the id made of the outlet and the code", {
    timeout: 20_000,
  }, async () => {
    const h = await startHub();
    hubs.push(h);
    const counter = await newDevice({ shop });
    devices.push(counter);
    const credentials = await createHubClient({ baseUrl: h.url }).claim(
      await counter.claimRequest(),
    );
    counter.connect(h.url, credentials);
    await counter.engine.settled();
    const client = createHubClient({ baseUrl: h.url, token: credentials.deviceToken });
    const milo = await saveProduct(counter.open.db, shop, product("Milo 1kg"));
    counter.engine.kick();
    await counter.engine.settled();
    const at = new Date().toISOString();
    const row = {
      id: `kl1:${code}`,
      ...shop,
      productId: milo,
      code,
      version: 5,
      updatedAt: at,
      archivedAt: null,
    };
    const push = (barcode: typeof row) =>
      client.pushCatalog({ ...EMPTY_CATALOG_ROWS, barcodes: [barcode] });
    await expect(push({ ...row, tenantId: "shop-b" })).rejects.toMatchObject({ status: 400 });
    await expect(push({ ...row, id: "kl1:9556001234567" })).rejects.toMatchObject({
      status: 400,
    });
    await expect(push({ ...row, id: `kl2:${code}` })).rejects.toMatchObject({ status: 400 });
    expect((await push(row)).applied).toBe(1);
  });
});

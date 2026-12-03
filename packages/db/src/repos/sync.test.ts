import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  applyCatalogRows,
  createDevice,
  createOutlet,
  createStaff,
  EMPTY_CATALOG_ROWS,
  exportCatalogRows,
  getDevice,
  loadCatalog,
  nextReceiptNumber,
  saveCategory,
  saveModifierGroup,
  saveProduct,
  updateOutlet,
} from "./index";

const scope = { tenantId: "t1", outletId: "kl1" };
let device: OpenDatabase;
let hub: OpenDatabase;

async function seed(db: OpenDatabase["db"]) {
  await createOutlet(db, { id: "kl1", tenantId: "t1", code: "KL1", name: "Kedai", country: "MY" });
  const categoryId = await saveCategory(db, scope, { name: "Drinks" });
  const groupId = await saveModifierGroup(db, scope, {
    name: "Sugar",
    modifiers: [{ name: "Less", price: 0 }],
  });
  const productId = await saveProduct(db, scope, {
    categoryId,
    name: "Teh Tarik",
    price: 320,
    taxCode: "SR6",
    modifierGroupIds: [groupId],
  });
  await createStaff(db, scope, { name: "Aminah", role: "owner", pin: "1234" });
  const counter = await createDevice(db, { ...scope, code: "T1", name: "Counter" });
  return { categoryId, groupId, productId, counter };
}

beforeEach(async () => {
  device = await openDatabase(":memory:");
  hub = await openDatabase(":memory:");
});
afterEach(() => {
  device.close();
  hub.close();
});

describe("catalog sync", () => {
  it("copies a device's whole catalog to an empty hub and back to a new device", async () => {
    const { productId, counter } = await seed(device.db);
    const rows = await exportCatalogRows(device.db, "t1");
    expect(rows.products[0]?.modifierGroupIds).toHaveLength(1);
    expect(rows.staff[0]?.pinHash).toBeTruthy();
    expect(rows.devices).toEqual([expect.objectContaining({ id: counter.id, code: "T1" })]);

    expect(await applyCatalogRows(hub.db, rows, "hub")).toEqual({ applied: 6, stale: [] });
    const fresh = await openDatabase(":memory:");
    await applyCatalogRows(fresh.db, await exportCatalogRows(hub.db, "t1"), "device");
    const catalog = await loadCatalog(fresh.db, scope);
    expect(catalog.products.map((p) => [p.id, p.name, p.modifierGroupIds.length])).toEqual([
      [productId, "Teh Tarik", 1],
    ]);
    expect(catalog.modifierGroups[0]?.modifiers.map((m) => m.name)).toEqual(["Less"]);
    expect((await exportCatalogRows(fresh.db, "t1")).staff).toEqual(rows.staff);
    expect(await exportCatalogRows(hub.db, "t2")).toEqual(EMPTY_CATALOG_ROWS);
    fresh.close();
  });

  it("lets the hub keep only newer versions, and devices keep only their unpushed changes", async () => {
    const { productId } = await seed(device.db);
    await applyCatalogRows(hub.db, await exportCatalogRows(device.db, "t1"), "hub");
    const before = new Date(Date.now() - 1000).toISOString();

    // The device renames the product (version 2) and changes its modifier groups.
    await saveProduct(device.db, scope, {
      id: productId,
      name: "Teh O",
      price: 300,
      taxCode: "SR6",
      categoryId: null,
      modifierGroupIds: [],
    });
    const changed = await exportCatalogRows(device.db, "t1", before);
    expect(changed.products.map((p) => p.name)).toEqual(["Teh O"]);
    expect(changed.devices).toEqual([]);

    await applyCatalogRows(hub.db, changed, "hub");
    const onHub = (await exportCatalogRows(hub.db, "t1")).products[0];
    expect(onHub).toMatchObject({ name: "Teh O", version: 2, modifierGroupIds: [] });

    // Resending the same version is stale on the hub.
    const again = await applyCatalogRows(hub.db, { ...changed, products: changed.products }, "hub");
    expect(again.applied).toBe(0);
    expect(again.stale).toContainEqual({ table: "products", id: productId });

    // A device with an unpushed newer outlet keeps it; equal versions take the hub's.
    await updateOutlet(device.db, "kl1", { name: "Kedai Baru" });
    const hubRows = await exportCatalogRows(hub.db, "t1");
    const applied = await applyCatalogRows(device.db, hubRows, "device");
    expect(applied.stale).toEqual([{ table: "outlets", id: "kl1" }]);
    expect((await exportCatalogRows(device.db, "t1")).outlets[0]?.name).toBe("Kedai Baru");
  });

  it("syncs device codes and names but never receipt counters", async () => {
    const { counter } = await seed(device.db);
    await nextReceiptNumber(device.db, {
      outletCode: "KL1",
      deviceId: counter.id,
      localDate: "2026-10-27",
    });
    const hubRows = await exportCatalogRows(device.db, "t1");
    await applyCatalogRows(
      device.db,
      { ...hubRows, devices: [{ ...counter, name: "Front" }] },
      "device",
    );
    expect(await getDevice(device.db, counter.id)).toMatchObject({ name: "Front", receiptSeq: 1 });
  });
});

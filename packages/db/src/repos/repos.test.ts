import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { schema } from "../index";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  archive,
  createDevice,
  createOutlet,
  createStaff,
  findStaffByPin,
  getOutlet,
  isCatalogEmpty,
  listStaff,
  loadCatalog,
  nextReceiptNumber,
  saveCategory,
  saveModifierGroup,
  saveProduct,
  updateDevice,
  updateOutlet,
  updateStaff,
} from "./index";
import { hashPin, verifyPin } from "./pin";

const scope = { tenantId: "t1", outletId: "kl1" };
let open: OpenDatabase;

beforeEach(async () => {
  open = await openDatabase(":memory:");
});
afterEach(() => open.close());

describe("outlets and devices", () => {
  it("creates an outlet with defaults and bumps its version on change", async () => {
    const outlet = await createOutlet(open.db, {
      id: "kl1",
      tenantId: "t1",
      code: "KL1",
      name: "Kedai Kopi",
      country: "MY",
    });
    expect(outlet).toMatchObject({
      version: 1,
      pricing: "exclusive",
      serviceChargeChannels: ["dine_in"],
      channelPricing: {},
    });
    const updated = await updateOutlet(open.db, "kl1", {
      serviceChargeBasisPoints: 1000,
      channelPricing: { delivery: "inclusive" },
    });
    expect(updated).toMatchObject({
      version: 2,
      serviceChargeBasisPoints: 1000,
      channelPricing: { delivery: "inclusive" },
    });
    expect(await getOutlet(open.db, "nope")).toBeUndefined();
    await expect(updateOutlet(open.db, "nope", { name: "x" })).rejects.toThrow(/not found/);
  });

  it("numbers receipts per device and restarts each day", async () => {
    const device = await createDevice(open.db, { ...scope, code: "T2", name: "Counter" });
    const next = (localDate: string) =>
      nextReceiptNumber(open.db, { outletCode: "KL1", deviceId: device.id, localDate });
    expect(await next("2026-10-27")).toBe("KL1-T2-0001");
    expect(await next("2026-10-27")).toBe("KL1-T2-0002");
    expect(await next("2026-10-28")).toBe("KL1-T2-0001");
    await updateDevice(open.db, device.id, { code: "T3" });
    expect(await next("2026-10-28")).toBe("KL1-T3-0002");
    await expect(updateDevice(open.db, "nope", { code: "x" })).rejects.toThrow(/not found/);
    await expect(
      nextReceiptNumber(open.db, { outletCode: "KL1", deviceId: "nope", localDate: "2026-10-28" }),
    ).rejects.toThrow();
  });
});

describe("staff", () => {
  it("logs in by PIN and never returns the hash", async () => {
    const owner = await createStaff(open.db, scope, { name: "Aminah", role: "owner", pin: "1234" });
    await createStaff(open.db, scope, { name: "Wei Ling", role: "cashier", pin: "5678" });
    expect(owner).not.toHaveProperty("pinHash");
    expect(await findStaffByPin(open.db, scope, "1234")).toMatchObject({
      name: "Aminah",
      role: "owner",
    });
    expect(await findStaffByPin(open.db, scope, "0000")).toBeUndefined();
    expect(await findStaffByPin(open.db, { ...scope, outletId: "other" }, "1234")).toBeUndefined();
    expect((await listStaff(open.db, scope)).map((s) => s.name)).toEqual(["Aminah", "Wei Ling"]);
  });

  it("keeps PINs unique and lets staff be changed or archived", async () => {
    const cashier = await createStaff(open.db, scope, {
      name: "Wei Ling",
      role: "cashier",
      pin: "5678",
    });
    await expect(
      createStaff(open.db, scope, { name: "Raj", role: "cashier", pin: "5678" }),
    ).rejects.toThrow(/already in use/);
    const changed = await updateStaff(open.db, scope, cashier.id, { pin: "5678", role: "manager" });
    expect(changed).toMatchObject({ role: "manager", version: 2 });
    await updateStaff(open.db, scope, cashier.id, { archived: true });
    expect(await findStaffByPin(open.db, scope, "5678")).toBeUndefined();
    await expect(updateStaff(open.db, scope, "nope", { name: "x" })).rejects.toThrow(/not found/);
  });

  it("hashes PINs with a salt", () => {
    const a = hashPin("1234", 1000);
    const b = hashPin("1234", 1000);
    expect(a.pinHash).not.toBe(b.pinHash);
    expect(verifyPin("1234", a)).toBe(true);
    expect(verifyPin("1235", a)).toBe(false);
    expect(() => hashPin("12a4")).toThrow(RangeError);
  });
});

describe("catalog", () => {
  it("saves and loads categories, products and modifier groups in order", async () => {
    expect(await isCatalogEmpty(open.db, scope)).toBe(true);
    const drinks = await saveCategory(open.db, scope, { name: "Drinks", sortOrder: 2 });
    const food = await saveCategory(open.db, scope, {
      name: "Food",
      sortOrder: 1,
      color: "#F59E0B",
    });
    const sugar = await saveModifierGroup(open.db, scope, {
      name: "Sugar",
      modifiers: [
        { name: "Kurang manis", price: 0 },
        { name: "Kosong", price: 0 },
      ],
    });
    const kopi = await saveProduct(open.db, scope, {
      categoryId: drinks,
      name: "Kopi",
      price: 220,
      taxCode: "SR6",
      modifierGroupIds: [sugar],
    });
    await saveProduct(open.db, scope, {
      categoryId: food,
      name: "Nasi lemak",
      price: 1290,
      taxCode: "SR6",
    });

    const catalog = await loadCatalog(open.db, scope);
    expect(catalog.categories.map((c) => c.name)).toEqual(["Food", "Drinks"]);
    expect(catalog.products.find((p) => p.id === kopi)).toMatchObject({
      price: 220,
      serviceCharge: true,
      modifierGroupIds: [sugar],
    });
    expect(catalog.modifierGroups[0]?.modifiers.map((m) => m.name)).toEqual([
      "Kurang manis",
      "Kosong",
    ]);
    expect(await isCatalogEmpty(open.db, scope)).toBe(false);
  });

  it("updates in place, archives removed modifiers and hides archived rows", async () => {
    const group = await saveModifierGroup(open.db, scope, {
      name: "Add-ons",
      maxSelect: 3,
      modifiers: [
        { name: "Egg", price: 150 },
        { name: "Sambal", price: 50 },
      ],
    });
    const egg = (await loadCatalog(open.db, scope)).modifierGroups[0]?.modifiers[0];
    await saveModifierGroup(open.db, scope, {
      id: group,
      name: "Add-ons",
      maxSelect: 3,
      modifiers: [{ id: egg?.id, name: "Telur", price: 200 }],
    });
    const product = await saveProduct(open.db, scope, {
      categoryId: null,
      name: "Roti",
      price: 150,
      taxCode: "SR6",
      modifierGroupIds: [group],
    });
    await saveProduct(open.db, scope, {
      id: product,
      categoryId: null,
      name: "Roti canai",
      price: 180,
      taxCode: "SR6",
    });

    let catalog = await loadCatalog(open.db, scope);
    expect(catalog.modifierGroups[0]?.modifiers).toMatchObject([
      { id: egg?.id, name: "Telur", price: 200, version: 2 },
    ]);
    expect(catalog.products[0]).toMatchObject({
      name: "Roti canai",
      price: 180,
      version: 2,
      modifierGroupIds: [group],
    });

    await archive(open.db, scope, schema.modifierGroups, [group]);
    await archive(open.db, scope, schema.products, []);
    catalog = await loadCatalog(open.db, scope);
    expect(catalog.modifierGroups).toEqual([]);
    expect(catalog.products[0]?.modifierGroupIds).toEqual([]);

    await archive(open.db, scope, schema.products, [product]);
    expect((await loadCatalog(open.db, scope)).products).toEqual([]);
  });

  it("rejects invalid prices and selection limits", async () => {
    await expect(
      saveProduct(open.db, scope, { categoryId: null, name: "x", price: 12.9, taxCode: "SR6" }),
    ).rejects.toThrow(RangeError);
    await expect(
      saveModifierGroup(open.db, scope, { name: "x", minSelect: 2, maxSelect: 1, modifiers: [] }),
    ).rejects.toThrow(RangeError);
    await expect(
      saveModifierGroup(open.db, scope, { name: "x", modifiers: [{ name: "y", price: 0.5 }] }),
    ).rejects.toThrow(RangeError);
  });
});

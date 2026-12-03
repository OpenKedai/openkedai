import { generatedCode } from "@openkedai/core";
import { saveProduct, updateDevice } from "@openkedai/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NotAllowedError } from "./attendance";
import { scopeOf } from "./context";
import { giveBarcodes, NoSegmentError, nextCodeForDevice } from "./generated-codes";
import { type Shop, startShop } from "./till.testkit";

let shop: Shop;
beforeEach(async () => {
  shop = await startShop();
});
afterEach(() => shop.close());

describe("codes a device makes for items (ADR 0042)", () => {
  it("draws from the device's own segment, past every code there, archived ones included", async () => {
    // The sample goods hold 040 000 0000001–4: the hub's segment, not T1's.
    expect(await nextCodeForDevice(shop.ctx, shop.owner)).toBe(generatedCode(1, 1));
    const scope = scopeOf(shop.ctx);
    await saveProduct(shop.ctx.db, scope, {
      categoryId: null,
      name: "Roti",
      price: 250,
      taxCode: "NT",
      barcodes: [generatedCode(1, 5)],
    });
    expect(await nextCodeForDevice(shop.ctx, shop.owner)).toBe(generatedCode(1, 6));
    // A code already in the open form is skipped too.
    expect(await nextCodeForDevice(shop.ctx, shop.owner, [generatedCode(1, 6)])).toBe(
      generatedCode(1, 7),
    );
    const roti = (await shop.catalog()).products.find((p) => p.name === "Roti");
    if (!roti) throw new Error("no roti");
    await saveProduct(shop.ctx.db, scope, { ...roti, barcodes: [] });
    expect(await nextCodeForDevice(shop.ctx, shop.owner)).toBe(generatedCode(1, 6));
  });

  it("is for owners and managers, on a device numbered T1 to T999", async () => {
    const cashier = await shop.staff("cashier");
    await expect(nextCodeForDevice(shop.ctx, cashier)).rejects.toBeInstanceOf(NotAllowedError);
    const manager = await shop.staff("manager");
    expect(await nextCodeForDevice(shop.ctx, manager)).toBe(generatedCode(1, 1));
    await updateDevice(shop.ctx.db, shop.ctx.deviceId, { code: "T1000" });
    const refused = await nextCodeForDevice(shop.ctx, manager).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(NoSegmentError);
    expect(refused).toMatchObject({ code: "noSegment" });
  });
});

describe("giving items without a code a barcode", () => {
  it("saves one new code on each item without any, and leaves the others", async () => {
    const { products } = await shop.catalog();
    const veg = products.find((p) => p.name === "Sayur-sayuran");
    const water = products.find((p) => p.name === "Air Mineral 500ml");
    if (!veg || !water) throw new Error("sample goods");
    await saveProduct(shop.ctx.db, scopeOf(shop.ctx), {
      categoryId: null,
      name: "Roti",
      price: 250,
      taxCode: "NT",
    });
    const roti = (await shop.catalog()).products.find((p) => p.name === "Roti");
    if (!roti) throw new Error("no roti");

    expect(await giveBarcodes(shop.ctx, shop.owner, [veg, water, roti])).toBe(2);
    const after = (await shop.catalog()).products;
    expect(after.find((p) => p.id === veg.id)?.barcodes).toEqual([generatedCode(1, 1)]);
    expect(after.find((p) => p.id === roti.id)?.barcodes).toEqual([generatedCode(1, 2)]);
    expect(after.find((p) => p.id === water.id)?.barcodes).toEqual(water.barcodes);
    const cashier = await shop.staff("cashier");
    const coded = after.filter((p) => p.barcodes.length > 0);
    await expect(giveBarcodes(shop.ctx, cashier, coded)).resolves.toBe(0);
    await expect(
      giveBarcodes(shop.ctx, cashier, [{ ...roti, barcodes: [] }]),
    ).rejects.toBeInstanceOf(NotAllowedError);
  });
});

/** ADR 0040's catalog columns, both ways between a device and a hub. */
import { describe, expect, it } from "vitest";
import { catalogForHub, outletRowSchema, productRowSchema } from "./catalog-schema";
import { HUB_FEATURES } from "./version";

const versioned = { version: 1, updatedAt: "2026-12-01T00:00:00.000Z", archivedAt: null };
const product = {
  id: "p1",
  tenantId: "t1",
  outletId: "kl1",
  categoryId: null,
  name: "T-shirt",
  price: 2500,
  taxCode: "NT",
  serviceCharge: false,
  sendToKitchen: false,
  sortOrder: 0,
  modifierGroupIds: [],
  ...versioned,
};

describe("stock columns in catalog rows (ADR 0040)", () => {
  it("default when an older side leaves them out, and are checked when given", () => {
    expect(productRowSchema.parse(product)).toMatchObject({
      trackStock: false,
      lowStock: null,
      parentId: null,
      variantLabel: null,
    });
    const stocked = {
      ...product,
      trackStock: true,
      lowStock: 5000,
      parentId: "p0",
      variantLabel: "L",
    };
    expect(productRowSchema.parse(stocked)).toMatchObject(stocked);
    expect(() => productRowSchema.parse({ ...product, lowStock: -1 })).toThrow();
    expect(() => productRowSchema.parse({ ...product, variantLabel: "x".repeat(61) })).toThrow();
    expect(HUB_FEATURES).toContain("stock");
  });

  it("are left out of what a device sends where they hold their default, for older hubs", () => {
    const rows = catalogForHub({
      organizations: [],
      outlets: [{ id: "kl1", organizationId: "org", warnOutOfStock: true, stockRole: "manager" }],
      products: [
        { ...product, trackStock: false, lowStock: null, parentId: null, variantLabel: null },
        { ...product, id: "p2", trackStock: true, lowStock: 0, parentId: "p1", variantLabel: "L" },
      ],
    });
    expect(rows.outlets).toEqual([{ id: "kl1" }]);
    expect(rows.products).toEqual([
      product,
      { ...product, id: "p2", trackStock: true, lowStock: 0, parentId: "p1", variantLabel: "L" },
    ]);
    expect(outletRowSchema.shape.stockRole.parse(undefined)).toBe("manager");
  });
});

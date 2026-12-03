import { describe, expect, it } from "vitest";
import { calculateBill } from "../bill";
import { type BasisPoints, sen } from "../money";
import { shelfPrice } from "./shelf-price";

describe("shelfPrice", () => {
  it("keeps a tax-inclusive price as entered, with the tax inside it", () => {
    expect(shelfPrice({ price: sen(1290), rateBasisPoints: 600, pricing: "inclusive" })).toEqual({
      price: 1290,
      tax: 73,
      includesTax: true,
    });
  });

  it("adds tax once, half up, to a price before tax", () => {
    expect(shelfPrice({ price: sen(1290), rateBasisPoints: 600, pricing: "exclusive" })).toEqual({
      price: 1367,
      tax: 77,
      includesTax: true,
    });
  });

  it("says nothing is included at a zero rate", () => {
    expect(shelfPrice({ price: sen(500), rateBasisPoints: 0, pricing: "exclusive" })).toEqual({
      price: 500,
      tax: 0,
      includesTax: false,
    });
  });

  it("equals a one-line, one-unit bill's total in both modes (property test)", () => {
    let seed = 11;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    for (let i = 0; i < 3000; i++) {
      const price = sen(Math.floor(random() * 1_000_000));
      const rateBasisPoints = Math.floor(random() * 2_000) as BasisPoints;
      const pricing = random() < 0.5 ? "inclusive" : "exclusive";
      const taxCode = { code: "X", kind: "standard" as const, rateBasisPoints, name: "X" };
      const bill = calculateBill(
        {
          pricing,
          serviceChargeBasisPoints: 0,
          lines: [{ id: "l", unitPrice: price, quantity: 1, taxCode: "X" }],
        },
        [taxCode],
      );
      const shelf = shelfPrice({ price, rateBasisPoints, pricing });
      expect(shelf.price).toBe(bill.total);
      expect(shelf.tax).toBe(bill.taxTotal);
    }
  });
});

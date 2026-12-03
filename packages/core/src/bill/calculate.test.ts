import { describe, expect, it } from "vitest";
import type { TaxCode } from "../country";
import { sen } from "../money";
import { calculateBill, lineAmount } from "./calculate";
import type { BillInput, BillLineInput } from "./types";

const TAX_CODES: TaxCode[] = [
  { code: "SR6", kind: "standard", rateBasisPoints: 600, name: "SST 6%" },
  { code: "SR8", kind: "standard", rateBasisPoints: 800, name: "SST 8%" },
  { code: "NT", kind: "not_taxable", rateBasisPoints: 0, name: "Not taxable" },
];

const line = (
  id: string,
  unitPrice: number,
  overrides: Partial<BillLineInput> = {},
): BillLineInput => ({
  id,
  unitPrice: sen(unitPrice),
  quantity: 1,
  taxCode: "SR6",
  ...overrides,
});

const bill = (lines: BillLineInput[], overrides: Partial<BillInput> = {}) =>
  calculateBill(
    { pricing: "exclusive", serviceChargeBasisPoints: 0, lines, ...overrides },
    TAX_CODES,
  );

describe("calculateBill", () => {
  it("totals an empty bill as zero", () => {
    expect(bill([])).toEqual({
      lines: [],
      itemsTotal: 0,
      discountTotal: 0,
      subtotal: 0,
      serviceCharge: 0,
      taxes: [],
      taxTotal: 0,
      total: 0,
    });
  });

  it("charges modifiers per unit of the item by default", () => {
    // Kopi 2.20 with an extra shot 1.00 and less sugar 0.00, twice.
    const result = bill([
      line("kopi", 220, { quantity: 2, modifiers: [{ price: sen(100) }, { price: sen(0) }] }),
    ]);
    expect(result.lines[0]).toEqual({
      id: "kopi",
      taxCode: "SR6",
      amount: 640,
      discount: 0,
      net: 640,
      tax: 38,
      serviceCharge: 0,
    });
  });

  it("prices a single line for previews", () => {
    expect(lineAmount(line("kopi", 220, { quantity: 2, modifiers: [{ price: sen(100) }] }))).toBe(
      640,
    );
  });

  it("supports modifier quantities and modifiers charged once per line", () => {
    const shots = bill([
      line("kopi", 220, { quantity: 2, modifiers: [{ price: sen(100), quantity: 2 }] }),
    ]);
    expect(shots.lines[0]?.amount).toBe(220 * 2 + 100 * 2 * 2);

    // Three slices of cake with one candle for the table.
    const cake = bill([
      line("cake", 1000, { quantity: 3, modifiers: [{ price: sen(500), per: "line" }] }),
    ]);
    expect(cake.lines[0]?.amount).toBe(3500);
  });

  it("allows negative modifiers but never a negative line", () => {
    const noEgg = bill([line("nasi", 1290, { modifiers: [{ price: sen(-150) }] })]);
    expect(noEgg.lines[0]?.amount).toBe(1140);
    expect(() => bill([line("nasi", 100, { modifiers: [{ price: sen(-150) }] })])).toThrow(
      RangeError,
    );
  });

  it.each([0, -1, 1.5])("rejects modifier quantity %s", (quantity) => {
    expect(() => bill([line("a", 100, { modifiers: [{ price: sen(10), quantity }] })])).toThrow(
      RangeError,
    );
  });

  it.each([0, -1, 1.5])("rejects quantity %s", (quantity) => {
    expect(() => bill([line("a", 100, { quantity })])).toThrow(RangeError);
  });

  it("rejects an unknown tax code", () => {
    expect(() => bill([line("a", 100, { taxCode: "GST" })])).toThrow(/Unknown tax code GST/);
  });

  it("applies line discounts before allocating the bill discount", () => {
    const result = bill(
      [
        line("a", 1000, { discount: { type: "percent", basisPoints: 5000 } }), // 10.00 − 5.00
        line("b", 500, { discount: { type: "amount", amount: sen(100) } }), // 5.00 − 1.00
      ],
      { billDiscount: { type: "amount", amount: sen(90) } }, // across 5.00 and 4.00
    );
    expect(result.lines.map((l) => l.discount)).toEqual([550, 140]);
    expect(result.itemsTotal).toBe(1500);
    expect(result.discountTotal).toBe(690);
    expect(result.subtotal).toBe(810);
  });

  it("caps fixed discounts at what they discount", () => {
    const line_ = bill([line("a", 100, { discount: { type: "amount", amount: sen(150) } })]);
    expect(line_.lines[0]).toMatchObject({ discount: 100, net: 0 });
    const bill_ = bill([line("a", 100)], { billDiscount: { type: "amount", amount: sen(150) } });
    expect(bill_).toMatchObject({ discountTotal: 100, total: 0 });
  });

  it("rejects negative and over-100% discounts", () => {
    expect(() => bill([line("a", 100, { discount: { type: "amount", amount: sen(-1) } })])).toThrow(
      RangeError,
    );
    expect(() =>
      bill([line("a", 100)], { billDiscount: { type: "percent", basisPoints: 10001 } }),
    ).toThrow(RangeError);
  });

  it("can discount a bill to zero", () => {
    const result = bill([line("a", 1290), line("b", 320)], {
      serviceChargeBasisPoints: 1000,
      billDiscount: { type: "percent", basisPoints: 10000 },
    });
    expect(result).toMatchObject({ subtotal: 0, serviceCharge: 0, taxTotal: 0, total: 0 });
  });

  it("charges service only on service-chargeable lines and never taxes it", () => {
    const result = bill([line("food", 2000), line("packaging", 50, { serviceCharge: false })], {
      serviceChargeBasisPoints: 1000,
    });
    expect(result.serviceCharge).toBe(200);
    expect(result.lines.map((line) => line.serviceCharge)).toEqual([200, 0]);
    expect(result.taxTotal).toBe(123); // 6% of 20.50, not of the service charge
    expect(result.total).toBe(2050 + 200 + 123);
  });

  it("lists taxes in tax-code order and rounds once per code", () => {
    const result = bill([
      line("beer", 1500, { taxCode: "SR8" }),
      line("a", 105),
      line("b", 105),
      line("bread", 437, { taxCode: "NT" }),
    ]);
    // 6% of 1.05 is 6.3 sen per line; rounded once per code: 6% of 2.10 = 12.6 → 13.
    expect(result.taxes).toEqual([
      { code: "SR6", kind: "standard", rateBasisPoints: 600, taxableAmount: 210, tax: 13 },
      { code: "SR8", kind: "standard", rateBasisPoints: 800, taxableAmount: 1500, tax: 120 },
      { code: "NT", kind: "not_taxable", rateBasisPoints: 0, taxableAmount: 437, tax: 0 },
    ]);
    expect(result.total).toBe(2147 + 133);
  });

  it("extracts tax from inclusive prices per code", () => {
    const result = bill([line("latte", 1060), line("beer", 1620, { taxCode: "SR8" })], {
      pricing: "inclusive",
    });
    expect(
      result.taxes.map(({ code, taxableAmount, tax }) => ({ code, taxableAmount, tax })),
    ).toEqual([
      { code: "SR6", taxableAmount: 1000, tax: 60 },
      { code: "SR8", taxableAmount: 1500, tax: 120 },
    ]);
    expect(result.taxTotal).toBe(180);
    expect(result.total).toBe(2680);
  });

  it("splits each code's tax across its lines exactly", () => {
    const result = bill([line("a", 105), line("b", 105), line("beer", 1500, { taxCode: "SR8" })]);
    // SR6 tax 13 across two equal lines: 6 each, the extra sen to the first.
    expect(result.lines.map((l) => l.tax)).toEqual([7, 6, 120]);
  });

  describe("service charge base", () => {
    it("is the price before tax by default, also for inclusive prices", () => {
      const result = bill([line("latte", 1060)], {
        pricing: "inclusive",
        serviceChargeBasisPoints: 1000,
      });
      expect(result.serviceCharge).toBe(100); // 10% of 10.00, not of 10.60
      expect(result.total).toBe(1160);
    });

    it("excludes the tax of lines without service charge", () => {
      const result = bill([line("food", 1060), line("packaging", 53, { serviceCharge: false })], {
        pricing: "inclusive",
        serviceChargeBasisPoints: 1000,
      });
      expect(result.lines.map((l) => l.tax)).toEqual([60, 3]);
      expect(result.serviceCharge).toBe(100);
      expect(result.total).toBe(1213);
    });

    it("can be the price after tax, for inclusive prices", () => {
      const result = bill([line("latte", 1060)], {
        pricing: "inclusive",
        serviceChargeBasisPoints: 1000,
        serviceChargeBase: "after_tax",
      });
      expect(result.serviceCharge).toBe(106);
      expect(result.total).toBe(1166);
    });

    it("can be the price after tax, for exclusive prices", () => {
      const result = bill([line("nasi-lemak", 1290), line("teh-tarik", 320)], {
        serviceChargeBasisPoints: 1000,
        serviceChargeBase: "after_tax",
      });
      expect(result.serviceCharge).toBe(171); // 10% of 16.10 + 0.97 SST
      expect(result.taxTotal).toBe(97); // service charge is still not taxed
      expect(result.total).toBe(1878);
    });
  });
});

describe("measured lines (ADR 0039)", () => {
  const prawns = (quantity: number, overrides: Partial<BillLineInput> = {}) =>
    line("prawns", 1290, { quantity, unit: "kg", taxCode: "NT", ...overrides });

  it("price per unit × thousandths, rounded half up once", () => {
    expect(lineAmount(prawns(346))).toBe(446);
    expect(lineAmount(line("chicken", 998, { quantity: 250, unit: "kg" }))).toBe(250);
    expect(lineAmount(line("fabric", 800, { quantity: 1, unit: "m" }))).toBe(1);
    expect(lineAmount(line("oil", 1, { quantity: 499, unit: "l" }))).toBe(0);
  });

  it("charges modifiers once for the line, whatever their per", () => {
    const modifiers = [{ price: sen(150) }, { price: sen(50), quantity: 2, per: "unit" as const }];
    expect(lineAmount(prawns(346, { modifiers }))).toBe(446 + 150 + 100);
    const asLine = modifiers.map((modifier) => ({ ...modifier, per: "line" as const }));
    expect(lineAmount(prawns(346, { modifiers: asLine }))).toBe(446 + 150 + 100);
  });

  it("refuses a quantity that isn't 1 to 1,000,000 whole thousandths", () => {
    expect(lineAmount(prawns(1_000_000))).toBe(1_290_000);
    for (const quantity of [0, -1, 1.5, 1_000_001]) {
      expect(() => lineAmount(prawns(quantity))).toThrow(RangeError);
    }
  });

  it("leaves pieces as they were: unit price × quantity, modifiers per unit", () => {
    expect(lineAmount(line("kopi", 220, { quantity: 346 }))).toBe(76_120);
    expect(lineAmount(line("kopi", 220, { quantity: 2, modifiers: [{ price: sen(100) }] }))).toBe(
      640,
    );
  });

  it("totals the rest of the bill from the line amount as for any line", () => {
    const result = bill([prawns(346), line("bread", 650, { quantity: 2, taxCode: "NT" })], {
      pricing: "inclusive",
    });
    expect(result.itemsTotal).toBe(1746);
    expect(result.total).toBe(1746);
  });
});

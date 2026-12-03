/**
 * Runs the shared Malaysia test vectors (packages/country-my/fixtures/vectors.json)
 * against core. Any port of OpenKedai's bill rules can check itself against the same file.
 */
import { describe, expect, it } from "vitest";
import pack from "../../country-my/data/pack.json";
import vectors from "../../country-my/fixtures/vectors.json";
import { type BillInput, calculateBill, type Discount, lineAmount } from "./bill";
import { readScaleLabel, type ScaleRule } from "./catalog";
import { parseCountryPack } from "./country";
import type { OrderEvent, OrderSplit } from "./events";
import { sen, sum } from "./money";
import { orderParts, replayOrder } from "./order";
import { isMeasureUnit } from "./quantity";
import { balanceDue, cashDue } from "./tender";

const malaysia = parseCountryPack(pack);

type VectorDiscount = { type: string; basisPoints?: number; amount?: number };
/** Lines may carry a `unit` (quantity in thousandths, ADR 0039) and a line `discount`. */
type VectorLine = {
  id: string;
  name: string;
  unitPrice: number;
  quantity: number;
  taxCode: string;
  unit?: string;
  discount?: VectorDiscount;
};
type VectorBill = Omit<(typeof vectors.bills)[number]["input"], "lines"> & {
  billDiscount?: VectorDiscount;
  lines: VectorLine[];
};

function unitOf(line: VectorLine) {
  if (line.unit === undefined) return {};
  if (!isMeasureUnit(line.unit)) throw new Error(`Unknown unit ${line.unit}`);
  return { unit: line.unit };
}

function toBillInput(input: VectorBill): BillInput {
  return {
    pricing: input.pricing as BillInput["pricing"],
    serviceChargeBasisPoints: input.serviceChargeBasisPoints,
    ...(input.billDiscount && { billDiscount: toDiscount(input.billDiscount) }),
    lines: input.lines.map((line) => ({
      id: line.id,
      unitPrice: sen(line.unitPrice),
      quantity: line.quantity,
      ...unitOf(line),
      taxCode: line.taxCode,
      ...(line.discount && { discount: toDiscount(line.discount) }),
    })),
  };
}

function toDiscount(discount: VectorDiscount): Discount {
  return discount.type === "percent"
    ? { type: "percent", basisPoints: discount.basisPoints as number }
    : { type: "amount", amount: sen(discount.amount as number) };
}

describe("Malaysia test vectors", () => {
  describe.each(vectors.bills)("$id: $scenario", ({ input, expected }) => {
    const billInput = toBillInput(input as VectorBill);
    const bill = calculateBill(billInput, malaysia.taxCodes);

    if ("lineAmounts" in expected) {
      it("prices each line, rounding a measured one half up once", () => {
        const amounts = Object.fromEntries(
          billInput.lines.map((line) => [line.id, lineAmount(line)]),
        );
        expect(amounts).toEqual(expected.lineAmounts);
        expect(Object.fromEntries(bill.lines.map((line) => [line.id, line.amount]))).toEqual(
          expected.lineAmounts,
        );
      });
    }

    it("totals the bill", () => {
      expect(bill.itemsTotal).toBe(expected.itemsTotal);
      expect(bill.discountTotal).toBe(expected.discountTotal);
      expect(bill.subtotal).toBe(expected.subtotal);
      expect(bill.serviceCharge).toBe(expected.serviceCharge);
      expect(bill.taxTotal).toBe(expected.taxTotal);
      expect(bill.total).toBe(expected.total);
    });

    it("summarises tax per code", () => {
      const taxes = bill.taxes.map(({ code, taxableAmount, tax }) => ({
        code,
        taxableAmount,
        tax,
      }));
      expect(taxes).toEqual(expected.taxes);
    });

    if ("lineDiscounts" in expected) {
      it("allocates the bill discount to lines", () => {
        const discounts = Object.fromEntries(bill.lines.map((line) => [line.id, line.discount]));
        expect(discounts).toEqual(expected.lineDiscounts);
      });
    }

    it("rounds only cash", () => {
      const cash = cashDue(bill.total, malaysia.cashRounding);
      expect({ due: cash.due, rounding: cash.rounding }).toEqual(expected.cash);
      expect(balanceDue(bill.total, [])).toBe(expected.card.due);
    });
  });

  describe.each(vectors.splitTenders)("$id: $scenario", ({ billTotal, payments, expected }) => {
    it("rounds only the cash remainder", () => {
      const paid = payments.map((payment) => ({ amount: sen(payment.amount) }));
      const remainder = balanceDue(sen(billTotal), paid);
      const cash = cashDue(remainder, malaysia.cashRounding);

      expect(cash.remainder).toBe(expected.cashRemainder);
      expect(cash.due).toBe(expected.cashDue);
      expect(cash.rounding).toBe(expected.rounding);
      const collected = sum([...paid.map((payment) => payment.amount), cash.due]);
      expect(collected).toBe(expected.totalCollected);
      expect(
        balanceDue(sen(billTotal), [...paid, { amount: cash.due, rounding: cash.rounding }]),
      ).toBe(0);
    });
  });

  describe.each(vectors.splits.cases)("$id: $scenario", ({ bill, split, expected }) => {
    const order = splitOrder(bill, split as OrderSplit);
    const parts = orderParts(order);

    it("splits the bill into parts that add up to it", () => {
      expect(order.conflicts).toEqual([]);
      expect(
        parts.map((part) => ({
          total: part.total,
          serviceCharge: part.serviceCharge,
          discount: part.discountTotal,
          taxes: part.taxes.map(({ code, taxableAmount, tax }) => ({ code, taxableAmount, tax })),
        })),
      ).toEqual(expected.map(({ cash: _, ...part }) => part));
    });

    it("rounds each part only when it is paid in cash", () => {
      expect(
        parts.map((part) => {
          const cash = cashDue(part.total, malaysia.cashRounding);
          return { due: cash.due, rounding: cash.rounding };
        }),
      ).toEqual(expected.map((part) => part.cash));
    });
  });

  describe("scaleLabels: codes read by the scale rules (ADR 0039)", () => {
    const rules = vectors.scaleLabels.rules as ScaleRule[];
    it.each(vectors.scaleLabels.cases as [string, Record<string, unknown> | null][])(
      "%s",
      (code, expected) => {
        expect(readScaleLabel(code, rules)).toEqual(expected && { code, ...expected });
      },
    );
  });

  describe(`${vectors.cashRounding.id}: ${vectors.cashRounding.scenario}`, () => {
    it.each(vectors.cashRounding.cases)("%i → %i", (amount, expected) => {
      expect(cashDue(sen(amount), malaysia.cashRounding).due).toBe(expected);
    });
  });
});

/** A bill vector as an open order, split as the split vector says. */
function splitOrder(billId: string, split: OrderSplit) {
  const vector = vectors.bills.find((entry) => entry.id === billId);
  if (!vector) throw new Error(`No bill vector ${billId}`);
  const input = vector.input as VectorBill;
  const event = (n: number, type: OrderEvent["type"], payload: unknown): OrderEvent =>
    ({
      id: `e${String(n).padStart(2, "0")}`,
      type,
      schemaVersion: 1,
      tenantId: "t1",
      outletId: "kl1",
      deviceId: "dev-1",
      staffId: "staff-1",
      orderId: "o1",
      deviceSeq: n,
      occurredAt: "2026-10-28T12:00:00+08:00",
      payload,
    }) as OrderEvent;
  const lines = input.lines.map((line, index) => {
    const code = malaysia.taxCodes.find((candidate) => candidate.code === line.taxCode);
    if (!code) throw new Error(`No tax code ${line.taxCode}`);
    return event(index + 2, "order.item_added", {
      lineId: line.id,
      productId: line.id,
      name: line.name,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      ...unitOf(line),
      modifiers: [],
      tax: { code: code.code, kind: code.kind, rateBasisPoints: code.rateBasisPoints },
      serviceCharge: true,
    });
  });
  const lineDiscounts = input.lines.flatMap((line, index) =>
    line.discount
      ? [
          event(10 + index, "order.discount_applied", {
            target: { kind: "line", lineId: line.id },
            discount: toDiscount(line.discount),
          }),
        ]
      : [],
  );
  const events = [
    event(1, "order.opened", {
      channel: "dine_in",
      pricing: input.pricing,
      serviceChargeBasisPoints: input.serviceChargeBasisPoints,
      serviceChargeBase: "before_tax",
    }),
    ...lines,
    ...lineDiscounts,
    ...(input.billDiscount
      ? [
          event(20, "order.discount_applied", {
            target: { kind: "bill" },
            discount: toDiscount(input.billDiscount),
          }),
        ]
      : []),
    event(30, "order.split_set", { split }),
  ];
  const order = replayOrder(events);
  if (!order) throw new Error("not opened");
  return order;
}

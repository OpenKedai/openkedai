/**
 * Property test for lines sold by weight or length (ADR 0039): random orders mixing pieces and
 * measured lines, with modifiers, discounts, service charge and tax codes. Measured lines are
 * priced half up once; splits (a measured line as one unit, whole or shared) add up to the bill
 * per code; partial refunds never give back more than was sold, and a line refunded in full
 * gives back exactly what it cost.
 */
import { describe, expect, it } from "vitest";
import type { OrderEvent, OrderSplit, RefundLine } from "../events";
import { type Money, sen, sum } from "../money";
import { MAX_MEASURED_QUANTITY, MEASURE_UNITS, splitUnitsOf } from "../quantity";
import { orderBill, orderLineAmount } from "./bill";
import { ev, open } from "./events.testkit";
import { orderParts } from "./parts";
import { refundableQuantities, refundLines, refundTotal } from "./refund";
import { replayOrder } from "./replay";
import type { Order } from "./types";

const CASES = 1000;

function order(...events: OrderEvent[]): Order {
  const result = replayOrder(events);
  if (!result) throw new Error("not opened");
  return result;
}

/** The exact half-up price of a measured line's goods, by BigInt, as a reference. */
function reference(unitPrice: number, thousandths: number): number {
  const exact = BigInt(unitPrice) * BigInt(thousandths);
  return Number(exact / 1000n + (exact % 1000n >= 500n ? 1n : 0n));
}

describe("measured lines (property test)", () => {
  it(`price, split and refund ${CASES} random orders to the sen`, () => {
    const random = mulberry32(20261202);
    const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    const choose = <T>(items: readonly T[]): T => items[int(0, items.length - 1)] as T;

    let splits = 0;
    let refunds = 0;
    let measuredLines = 0;
    for (let run = 0; run < CASES; run++) {
      const events: OrderEvent[] = [
        open("e000", {
          pricing: choose(["exclusive", "inclusive"] as const),
          serviceChargeBasisPoints: choose([0, 500, 1000]),
          serviceChargeBase: choose(["before_tax", "after_tax"] as const),
        }),
      ];
      let seq = 1;
      const next = () => `e${String(seq++).padStart(3, "0")}`;
      const lines: { lineId: string; quantity: number; measured: boolean; unitPrice: number }[] =
        [];
      for (let i = 0; i < int(1, 6); i++) {
        const lineId = `l${i}`;
        const measured = random() < 0.55;
        // Mostly shop-sized weights, sometimes anything up to the cap.
        const quantity = measured
          ? random() < 0.9
            ? int(1, 5000)
            : int(1, MAX_MEASURED_QUANTITY)
          : int(1, 4);
        const unitPrice = int(0, 20_000);
        lines.push({ lineId, quantity, measured, unitPrice });
        const taxCode = choose(["SR6", "SR8", "NT"]);
        const rate = taxCode === "SR8" ? 800 : taxCode === "SR6" ? 600 : 0;
        events.push(
          ev(next(), "order.item_added", {
            lineId,
            productId: `p${i}`,
            name: `Item ${i}`,
            unitPrice: sen(unitPrice),
            quantity,
            ...(measured && { unit: choose(MEASURE_UNITS) }),
            modifiers:
              random() < 0.3
                ? [
                    {
                      modifierId: "m",
                      name: "Extra",
                      price: sen(int(0, 300)),
                      per: choose(["unit", "line"] as const),
                    },
                  ]
                : [],
            tax: {
              code: taxCode,
              kind: rate > 0 ? "standard" : "not_taxable",
              rateBasisPoints: rate,
            },
            serviceCharge: random() < 0.85,
          }),
        );
        if (random() < 0.25) {
          events.push(
            ev(next(), "order.discount_applied", {
              target: { kind: "line", lineId },
              discount:
                random() < 0.5
                  ? { type: "percent", basisPoints: int(0, 10_000) }
                  : { type: "amount", amount: sen(int(0, 3000)) },
            }),
          );
        }
      }
      if (random() < 0.3) {
        events.push(
          ev(next(), "order.discount_applied", {
            target: { kind: "bill" },
            discount:
              random() < 0.5
                ? { type: "percent", basisPoints: int(0, 5000) }
                : { type: "amount", amount: sen(int(0, 5000)) },
          }),
        );
      }

      const before = order(...events);
      expect(before.conflicts).toEqual([]);
      const bill = orderBill(before);
      for (const line of before.lines) {
        const spec = lines.find((entry) => entry.lineId === line.lineId);
        if (!spec?.measured) continue;
        measuredLines += 1;
        // The line's goods: half up once, then its modifiers once whatever their `per`.
        const modifiers = sum(line.modifiers.map((modifier) => modifier.price));
        expect(orderLineAmount(line)).toBe(reference(spec.unitPrice, spec.quantity) + modifiers);
      }
      if (bill.total <= 0) continue;

      // A split: by items (a measured line is one unit), equally, or by amounts.
      const count = int(2, 5);
      const partIds = Array.from({ length: count }, (_, i) => `part${i}`);
      const kind = choose(["items", "items", "equal", "amount"] as const);
      let split: OrderSplit | undefined;
      if (kind === "equal") {
        split = { by: "equal", parts: partIds.map((partId) => ({ partId })) };
      } else if (kind === "amount" && bill.total > count) {
        const amounts: Money[] = [];
        let left = bill.total - 1;
        for (let i = 0; i < count - 1 && left >= 1; i++) {
          const amount = int(1, Math.max(1, Math.floor(left / 2)));
          amounts.push(sen(amount));
          left -= amount;
        }
        split = {
          by: "amount",
          parts: [
            ...amounts.map((amount, i) => ({ partId: `part${i}`, amount })),
            { partId: "rest" },
          ],
        };
      } else if (kind === "items") {
        const parts = partIds.map((partId) => ({
          partId,
          lines: [] as { lineId: string; units: number; of: number }[],
        }));
        for (const line of before.lines) {
          const units = splitUnitsOf(line);
          if (line.unit) expect(units).toBe(1);
          if (random() < 0.35) {
            const sharing = parts.filter(() => random() < 0.6);
            const holders = sharing.length > 0 ? sharing : [choose(parts)];
            for (const part of holders) {
              part.lines.push({ lineId: line.lineId, units: 1, of: holders.length });
            }
          } else {
            const taken = new Map<number, number>();
            for (let unit = 0; unit < units; unit++) {
              const index = int(0, count - 1);
              taken.set(index, (taken.get(index) ?? 0) + 1);
            }
            for (const [index, n] of taken) {
              parts[index]?.lines.push({ lineId: line.lineId, units: n, of: units });
            }
          }
        }
        const filled = parts.filter((part) => part.lines.length > 0);
        if (filled.length >= 2) split = { by: "items", parts: filled };
      }
      if (split) {
        const splitOrder = order(...events, ev(next(), "order.split_set", { split }));
        expect(splitOrder.conflicts).toEqual([]);
        splits += 1;
        const parts = orderParts(splitOrder);
        const total = (pick: (part: (typeof parts)[number]) => Money) => sum(parts.map(pick));
        expect(total((part) => part.total)).toBe(bill.total);
        expect(total((part) => part.serviceCharge)).toBe(bill.serviceCharge);
        expect(total((part) => part.discountTotal)).toBe(bill.discountTotal);
        for (const code of bill.taxes) {
          const ofCode = parts.flatMap((part) =>
            part.taxes.filter((tax) => tax.code === code.code),
          );
          expect(sum(ofCode.map((tax) => tax.tax))).toBe(code.tax);
          expect(sum(ofCode.map((tax) => tax.taxableAmount))).toBe(code.taxableAmount);
        }
        for (const part of parts) expect(part.total).toBeGreaterThanOrEqual(0);
      }

      // Paid and closed, then refunded in random parts.
      events.push(
        ev(next(), "order.payment_recorded", {
          paymentId: "pay",
          method: "card",
          amount: bill.total,
          rounding: sen(0),
        }),
        ev(next(), "order.closed", { receiptNumber: `K1-T1-${run}` }),
      );
      let paid = order(...events);
      expect(paid.status).toBe("closed");
      const given = new Map<string, RefundLine[]>();
      for (let round = 0; round < 4; round++) {
        const left = refundableQuantities(paid);
        const requests = [...left]
          .filter(([, quantity]) => quantity > 0 && random() < 0.6)
          .map(([lineId, quantity]) => ({
            lineId,
            quantity: round === 3 || random() < 0.3 ? quantity : int(1, quantity),
          }));
        if (requests.length === 0) continue;
        // Never more than is left of a line.
        const over = requests[0] as { lineId: string; quantity: number };
        const most = left.get(over.lineId) as number;
        expect(() => refundLines(paid, [{ lineId: over.lineId, quantity: most + 1 }])).toThrow(
          RangeError,
        );
        const refundLinesNow = refundLines(paid, requests);
        events.push(
          ev(next(), "order.refunded", {
            refundId: `r${round}`,
            method: "card",
            amount: refundTotal(paid, refundLinesNow),
            reason: "Test",
            lines: refundLinesNow,
          }),
        );
        paid = order(...events);
        expect(paid.conflicts).toEqual([]);
        refunds += 1;
        for (const line of refundLinesNow) {
          given.set(line.lineId, [...(given.get(line.lineId) ?? []), line]);
        }
      }
      for (const billLine of bill.lines) {
        const back = given.get(billLine.id) ?? [];
        const net = sum(back.map((line) => line.net));
        const tax = sum(back.map((line) => line.tax));
        const serviceCharge = sum(back.map((line) => line.serviceCharge));
        expect(net).toBeLessThanOrEqual(billLine.net);
        expect(serviceCharge).toBeLessThanOrEqual(billLine.serviceCharge);
        expect(tax).toBeLessThanOrEqual(billLine.tax);
        if (refundableQuantities(paid).get(billLine.id) === 0) {
          expect({ net, tax, serviceCharge }).toEqual({
            net: billLine.net,
            tax: billLine.tax,
            serviceCharge: billLine.serviceCharge,
          });
        }
      }
      const refunded = sum(paid.refunds.map((refund) => refund.amount));
      expect(refunded).toBeLessThanOrEqual(bill.total);
      if ([...refundableQuantities(paid).values()].every((quantity) => quantity === 0)) {
        expect(refunded).toBe(bill.total);
      }
    }
    expect(measuredLines).toBeGreaterThan(1000);
    expect(splits).toBeGreaterThan(600);
    expect(refunds).toBeGreaterThan(1000);
  });
});

/** Small seeded PRNG so the property test is reproducible without a dependency. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

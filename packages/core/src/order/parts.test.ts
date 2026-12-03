import { describe, expect, it } from "vitest";
import type { OrderEvent, OrderSplit } from "../events";
import { type Money, sen, sum } from "../money";
import { orderBalance, orderBill } from "./bill";
import { addItem, ev, open } from "./events.testkit";
import { orderParts } from "./parts";
import { replayOrder } from "./replay";
import type { Order } from "./types";

function order(...events: OrderEvent[]): Order {
  const result = replayOrder(events);
  if (!result) throw new Error("not opened");
  return result;
}

/** V1: nasi lemak 12.90 and teh tarik 3.20, 10% service charge, SR6: RM18.68. */
const v1 = (split: OrderSplit, ...more: OrderEvent[]) =>
  order(
    open("e01"),
    addItem("e02", "l1", 1290),
    addItem("e03", "l2", 320),
    ev("e04", "order.split_set", { split }),
    ...more,
  );

const pick = (part: ReturnType<typeof orderParts>[number]) => ({
  total: part.total,
  subtotal: part.subtotal,
  serviceCharge: part.serviceCharge,
  taxes: part.taxes.map(({ code, taxableAmount, tax }) => ({ code, taxableAmount, tax })),
});

describe("orderParts", () => {
  it("is empty for an order that isn't split", () => {
    expect(orderParts(order(open("e01"), addItem("e02", "l1", 1290)))).toEqual([]);
  });

  it("splits V1 equally to the sen, with tax and service charge in proportion", () => {
    const parts = orderParts(v1({ by: "equal", parts: [{ partId: "a" }, { partId: "b" }] }));
    expect(parts.map(pick)).toEqual([
      {
        total: 934,
        subtotal: 805,
        serviceCharge: 80,
        taxes: [{ code: "SR6", taxableAmount: 805, tax: 49 }],
      },
      {
        total: 934,
        subtotal: 805,
        serviceCharge: 81,
        taxes: [{ code: "SR6", taxableAmount: 805, tax: 48 }],
      },
    ]);
    expect(parts.map((part) => part.number)).toEqual([1, 2]);
    expect(parts[0]?.lines).toEqual([]);
  });

  it("splits V1 by items from the whole bill's tax and service charge per line", () => {
    const parts = orderParts(
      v1({
        by: "items",
        parts: [
          { partId: "a", seat: 1, lines: [{ lineId: "l1", units: 1, of: 1 }] },
          { partId: "b", lines: [{ lineId: "l2", units: 1, of: 1 }] },
        ],
      }),
    );
    expect(parts.map((part) => part.seat)).toEqual([1, undefined]);
    // The bill's 97 sen of SST is 78 + 19 by line, its 161 sen of service charge 129 + 32.
    expect(parts.map(pick)).toEqual([
      {
        total: 1497,
        subtotal: 1290,
        serviceCharge: 129,
        taxes: [{ code: "SR6", taxableAmount: 1290, tax: 78 }],
      },
      {
        total: 371,
        subtotal: 320,
        serviceCharge: 32,
        taxes: [{ code: "SR6", taxableAmount: 320, tax: 19 }],
      },
    ]);
    expect(parts[1]?.lines).toEqual([
      {
        lineId: "l2",
        units: 1,
        of: 1,
        amount: 320,
        discount: 0,
        net: 320,
        tax: 19,
        serviceCharge: 32,
      },
    ]);
  });

  it("shares an item between parts", () => {
    const parts = orderParts(
      v1({
        by: "items",
        parts: [
          {
            partId: "a",
            lines: [
              { lineId: "l1", units: 1, of: 2 },
              { lineId: "l2", units: 1, of: 1 },
            ],
          },
          { partId: "b", lines: [{ lineId: "l1", units: 1, of: 2 }] },
        ],
      }),
    );
    expect(parts.map((part) => part.total)).toEqual([1120, 748]);
    expect(sum(parts.map((part) => part.total))).toBe(1868);
  });

  it("gives the last part of an amount split the rest", () => {
    const parts = orderParts(
      v1({ by: "amount", parts: [{ partId: "a", amount: sen(1000) }, { partId: "b" }] }),
    );
    expect(parts.map((part) => part.total)).toEqual([1000, 868]);
    expect(parts.map(pick)[0]).toEqual({
      total: 1000,
      subtotal: 862,
      serviceCharge: 86,
      taxes: [{ code: "SR6", taxableAmount: 862, tax: 52 }],
    });
  });

  it("tracks each part's payments, cash rounding and receipt", () => {
    const split = v1(
      { by: "equal", parts: [{ partId: "a" }, { partId: "b" }] },
      ev("e05", "order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: sen(935),
        rounding: sen(1),
        tendered: sen(1000),
        change: sen(65),
        partId: "a",
      }),
      ev("e06", "order.part_closed", { partId: "a", receiptNumber: "KL1-T1-0001" }),
    );
    const [a, b] = orderParts(split);
    expect(a).toMatchObject({ rounding: 1, paid: 935, balance: 0 });
    expect(a?.closed).toMatchObject({ receiptNumber: "KL1-T1-0001" });
    expect(b).toMatchObject({ rounding: 0, paid: 0, balance: 934 });
    expect(b?.closed).toBeUndefined();
    // The order still owes exactly what its open parts owe.
    expect(orderBalance(split)).toBe(934);
  });
});

describe("orderParts (property test)", () => {
  it("always adds up exactly to the bill, per code, with sensible parts", () => {
    const random = mulberry32(20261028);
    const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    const choose = <T>(items: readonly T[]): T => items[int(0, items.length - 1)] as T;

    let checked = 0;
    for (let run = 0; run < 1500; run++) {
      const events: OrderEvent[] = [
        open("e000", {
          pricing: choose(["exclusive", "inclusive"] as const),
          serviceChargeBasisPoints: choose([0, 500, 1000]),
          serviceChargeBase: choose(["before_tax", "after_tax"] as const),
        }),
      ];
      let seq = 1;
      const next = () => `e${String(seq++).padStart(3, "0")}`;
      const lineCount = int(1, 7);
      const lineIds: string[] = [];
      const quantities = new Map<string, number>();
      for (let i = 0; i < lineCount; i++) {
        const lineId = `l${i}`;
        const quantity = int(1, 4);
        lineIds.push(lineId);
        quantities.set(lineId, quantity);
        const taxCode = choose(["SR6", "SR6", "SR8", "ZR"]);
        const rate = taxCode === "SR8" ? 800 : taxCode === "SR6" ? 600 : 0;
        events.push(
          ev(next(), "order.item_added", {
            lineId,
            productId: `p${i}`,
            name: `Item ${i}`,
            unitPrice: sen(int(0, 6000)),
            quantity,
            modifiers:
              random() < 0.3 ? [{ modifierId: "m", name: "Extra", price: sen(int(0, 300)) }] : [],
            tax: {
              code: taxCode,
              kind: rate > 0 ? "standard" : "zero",
              rateBasisPoints: rate,
            },
            serviceCharge: random() < 0.85,
          }),
        );
        if (random() < 0.2) {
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
      const bill = orderBill(before);
      if (bill.total <= 0) continue;

      const count = int(2, 6);
      const partIds = Array.from({ length: count }, (_, i) => `part${i}`);
      const kind = choose(["items", "equal", "amount"] as const);
      let split: OrderSplit;
      if (kind === "equal") {
        split = { by: "equal", parts: partIds.map((partId) => ({ partId })) };
      } else if (kind === "amount") {
        const amounts: Money[] = [];
        let left = bill.total - 1;
        for (let i = 0; i < count - 1; i++) {
          if (left < 1) break;
          const amount = int(1, Math.max(1, Math.floor(left / 2)));
          amounts.push(sen(amount));
          left -= amount;
        }
        if (amounts.length === 0) continue;
        split = {
          by: "amount",
          parts: [
            ...amounts.map((amount, i) => ({ partId: `part${i}`, amount })),
            { partId: "rest" },
          ],
        };
      } else {
        const parts = partIds.map((partId) => ({
          partId,
          lines: [] as { lineId: string; units: number; of: number }[],
        }));
        for (const lineId of lineIds) {
          const quantity = quantities.get(lineId) as number;
          if (random() < 0.3) {
            // Shared between some parts.
            const sharing = parts.filter(() => random() < 0.6);
            const holders = sharing.length > 0 ? sharing : [choose(parts)];
            for (const part of holders) part.lines.push({ lineId, units: 1, of: holders.length });
          } else {
            const units = new Map<number, number>();
            for (let unit = 0; unit < quantity; unit++) {
              const index = int(0, count - 1);
              units.set(index, (units.get(index) ?? 0) + 1);
            }
            for (const [index, taken] of units) {
              parts[index]?.lines.push({ lineId, units: taken, of: quantity });
            }
          }
        }
        const filled = parts.filter((part) => part.lines.length > 0);
        if (filled.length < 2) continue;
        split = { by: "items", parts: filled };
      }

      const splitOrder = order(...events, ev(next(), "order.split_set", { split }));
      expect(splitOrder.conflicts).toEqual([]);
      checked += 1;
      const parts = orderParts(splitOrder);
      const total = (pick: (part: (typeof parts)[number]) => Money) => sum(parts.map(pick));

      expect(total((part) => part.total)).toBe(bill.total);
      expect(total((part) => part.subtotal)).toBe(bill.subtotal);
      expect(total((part) => part.itemsTotal)).toBe(bill.itemsTotal);
      expect(total((part) => part.discountTotal)).toBe(bill.discountTotal);
      expect(total((part) => part.serviceCharge)).toBe(bill.serviceCharge);
      expect(total((part) => part.taxTotal)).toBe(bill.taxTotal);
      for (const code of bill.taxes) {
        const ofCode = parts.flatMap((part) => part.taxes.filter((tax) => tax.code === code.code));
        expect(sum(ofCode.map((tax) => tax.tax))).toBe(code.tax);
        expect(sum(ofCode.map((tax) => tax.taxableAmount))).toBe(code.taxableAmount);
      }
      const inclusive = splitOrder.pricing === "inclusive";
      for (const part of parts) {
        for (const amount of [part.total, part.subtotal, part.discountTotal, part.serviceCharge]) {
          expect(amount).toBeGreaterThanOrEqual(0);
        }
        for (const tax of part.taxes) {
          expect(tax.tax).toBeGreaterThanOrEqual(0);
          expect(tax.taxableAmount).toBeGreaterThanOrEqual(0);
        }
        expect(part.itemsTotal - part.discountTotal).toBe(part.subtotal);
        const expected = part.subtotal + part.serviceCharge + (inclusive ? 0 : part.taxTotal);
        expect(part.total).toBe(expected);
        expect(part.balance).toBe(part.total);
      }
      if (split.by === "equal") {
        const totals = parts.map((part) => part.total);
        expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(1);
      }
      if (split.by === "amount") {
        for (const [i, part] of split.parts.slice(0, -1).entries()) {
          expect(parts[i]?.total).toBe(part.amount);
        }
      }
      if (split.by === "items") {
        for (const line of bill.lines) {
          const shares = parts.flatMap((part) =>
            part.lines.filter((entry) => entry.lineId === line.id),
          );
          expect(sum(shares.map((share) => share.net))).toBe(line.net);
          expect(sum(shares.map((share) => share.tax))).toBe(line.tax);
          expect(sum(shares.map((share) => share.discount))).toBe(line.discount);
          expect(sum(shares.map((share) => share.serviceCharge))).toBe(line.serviceCharge);
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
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

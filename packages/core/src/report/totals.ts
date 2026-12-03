import type { Bill, TaxSummary } from "../bill";
import { PAYMENT_METHODS, type PaymentMethod } from "../events";
import { add, type Money, sum } from "../money";

/** Bills added up: what a shift or period sold. Amounts are in sen. */
export type SalesTotals = {
  orders: number;
  /** Line amounts before discounts. */
  itemsTotal: Money;
  discountTotal: Money;
  /** After discounts; includes tax when prices are inclusive. */
  subtotal: Money;
  serviceCharge: Money;
  /** One row per tax code and rate, ordered by code. */
  taxes: TaxSummary[];
  taxTotal: Money;
  total: Money;
};

export type MethodTotal = { method: PaymentMethod; count: number; amount: Money };

/** Payments by method, and by payment type (owner's or plugin's) within a method. */
export type TenderTotal = MethodTotal & { tender?: { id: string; name: string } };

export function salesTotals(bills: readonly Bill[]): SalesTotals {
  const total = (pick: (bill: Bill) => Money) => sum(bills.map(pick));
  return {
    orders: bills.length,
    itemsTotal: total((bill) => bill.itemsTotal),
    discountTotal: total((bill) => bill.discountTotal),
    subtotal: total((bill) => bill.subtotal),
    serviceCharge: total((bill) => bill.serviceCharge),
    taxes: taxesOf(bills.flatMap((bill) => bill.taxes)),
    taxTotal: total((bill) => bill.taxTotal),
    total: total((bill) => bill.total),
  };
}

/** Totals by payment method, in the usual order; methods with none are left out. */
export function byMethod(
  entries: readonly { method: PaymentMethod; amount: Money }[],
): MethodTotal[] {
  return PAYMENT_METHODS.map((method) => {
    const matching = entries.filter((entry) => entry.method === method);
    return { method, count: matching.length, amount: sum(matching.map((entry) => entry.amount)) };
  }).filter((entry) => entry.count > 0);
}

/**
 * Totals by method in the usual order, each method's payments without a payment type first,
 * then one row per payment type in the order first used. Methods with none are left out.
 */
export function byTender(
  entries: readonly {
    method: PaymentMethod;
    amount: Money;
    tender?: { id: string; name: string };
  }[],
): TenderTotal[] {
  const rows: TenderTotal[] = [];
  for (const method of PAYMENT_METHODS) {
    const ofMethod = entries.filter((entry) => entry.method === method);
    const groups = new Map<string, typeof ofMethod>();
    for (const entry of ofMethod) {
      const key = entry.tender ? `t:${entry.tender.id}` : "";
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const plain = groups.get("");
    if (plain) rows.push(row(method, plain));
    for (const [key, group] of groups) {
      const tender = group[0]?.tender;
      if (key !== "" && tender) rows.push({ ...row(method, group), tender });
    }
  }
  return rows;
}

function row(method: PaymentMethod, entries: readonly { amount: Money }[]): MethodTotal {
  return { method, count: entries.length, amount: sum(entries.map((entry) => entry.amount)) };
}

/** Adds up tax rows by code and rate (a rate change gives two rows). */
function taxesOf(rows: readonly TaxSummary[]): TaxSummary[] {
  const merged = new Map<string, TaxSummary>();
  for (const row of rows) {
    const key = `${row.code}\u0000${row.rateBasisPoints}`;
    const existing = merged.get(key);
    merged.set(
      key,
      existing
        ? {
            ...existing,
            taxableAmount: add(existing.taxableAmount, row.taxableAmount),
            tax: add(existing.tax, row.tax),
          }
        : { ...row },
    );
  }
  return [...merged.values()].sort((a, b) =>
    a.code === b.code ? a.rateBasisPoints - b.rateBasisPoints : a.code < b.code ? -1 : 1,
  );
}

import type { TaxKind } from "../country";
import { add, type Money, subtract, sum, ZERO } from "../money";
import { orderBill } from "../order/bill";
import { refundTaxes } from "../order/refund";
import type { Order } from "../order/types";
import { localDate, type Period } from "./sales";

/** One tax code's sales on a day: the amount excluding tax, after discounts, and the tax. */
export type ConsolidatedTax = {
  code: string;
  kind: TaxKind;
  rateBasisPoints: number;
  amount: Money;
  tax: Money;
};

/**
 * One receipt series' sales on one day: a line per tax code on a consolidated e-invoice
 * (MyInvois quotes the receipts as a range). A series is an outlet's device, e.g. `KL1-T2`.
 */
export type ConsolidatedDay = {
  series: string;
  date: string;
  receipts: { first: string; last: string; count: number };
  /** By code, then rate. */
  taxes: ConsolidatedTax[];
  /** Untaxed (ADR 0006). */
  serviceCharge: Money;
  /** Cash rounding on the payments, less rounding on refunds netted here. */
  rounding: Money;
};

export type ConsolidatedTotals = {
  taxes: ConsolidatedTax[];
  /** Amounts excluding tax and service charge. */
  net: Money;
  serviceCharge: Money;
  taxTotal: Money;
  /** net + service charge + tax: what the bills came to. */
  total: Money;
  rounding: Money;
  /** total + rounding: what customers paid. */
  payable: Money;
};

export type Consolidation = Period & {
  /** By series, then date. */
  days: ConsolidatedDay[];
  orders: number;
  /** Orders left out because they have an e-invoice of their own. */
  excluded: number;
  /**
   * Refunds taken in the period on these orders: netted from their day's sales, or left for
   * refund notes (with `refunds: "gross"`, or a refund recorded before refunds had lines).
   */
  refunds: { netted: number; notNetted: number };
  totals: ConsolidatedTotals;
};

export type ConsolidateOptions = {
  /** Whether refunds in the same period reduce the sales (`net`) or stay for refund notes. */
  refunds: "net" | "gross";
  /** Orders with an e-invoice of their own. */
  exclude?: ReadonlySet<string>;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A receipt number without its count: `KL1-T2-0042/2` is in series `KL1-T2`. */
export function receiptSeries(receiptNumber: string): string {
  const dash = receiptNumber.lastIndexOf("-");
  return dash < 0 ? receiptNumber : receiptNumber.slice(0, dash);
}

/**
 * The sales of a period for a consolidated e-invoice: orders closed in the period, by the
 * series and local date of their receipt, then by tax code. Amounts come from each order's
 * bill, so they agree with the sales report and Z-reports to the sen.
 */
export function consolidate(
  orders: readonly Order[],
  period: Period,
  options: ConsolidateOptions,
): Consolidation {
  if (!DATE.test(period.from) || !DATE.test(period.to) || period.from > period.to) {
    throw new RangeError("A period is two dates, YYYY-MM-DD, the first not after the second");
  }
  const within = (at: string) => {
    const date = localDate(at);
    return date >= period.from && date <= period.to;
  };
  const closed = orders.filter(
    (order): order is Order & { closed: NonNullable<Order["closed"]> } =>
      order.status === "closed" && order.closed !== undefined && within(order.closed.at),
  );
  const included = closed.filter((order) => !options.exclude?.has(order.id));
  const days = new Map<string, Building>();
  const refunds = { netted: 0, notNetted: 0 };

  for (const order of included) {
    const series = receiptSeries(order.closed.receiptNumber);
    const date = localDate(order.closed.at);
    const key = `${series}\u0000${date}`;
    const day = days.get(key) ?? newDay(series, date);
    days.set(key, day);
    for (const receipt of receiptsOf(order)) day.receipts.add(receipt);
    const bill = orderBill(order);
    for (const row of bill.taxes) addTax(day, { ...row, amount: row.taxableAmount }, 1);
    day.serviceCharge = add(day.serviceCharge, bill.serviceCharge);
    day.rounding = add(day.rounding, sum(order.payments.map((payment) => payment.rounding)));

    for (const refund of order.refunds.filter((r) => within(r.at))) {
      if (options.refunds === "gross" || !refund.lines) {
        refunds.notNetted += 1;
        continue;
      }
      refunds.netted += 1;
      for (const row of refundTaxes(order, refund)) {
        addTax(day, { ...row, amount: row.taxableAmount }, -1);
      }
      const charge = sum(refund.lines.map((line) => line.serviceCharge));
      day.serviceCharge = subtract(day.serviceCharge, charge);
      day.rounding = subtract(day.rounding, refund.rounding ?? ZERO);
    }
  }

  const finished = [...days.values()]
    .map(finish)
    .sort((a, b) =>
      a.series === b.series ? compare(a.date, b.date) : compare(a.series, b.series),
    );
  return {
    from: period.from,
    to: period.to,
    days: finished,
    orders: included.length,
    excluded: closed.length - included.length,
    refunds,
    totals: consolidatedTotals(finished),
  };
}

/** The totals of some days: a whole period, or the days one document carries. */
export function consolidatedTotals(days: readonly ConsolidatedDay[]): ConsolidatedTotals {
  const merged = newDay("", "");
  for (const day of days) for (const row of day.taxes) addTax(merged, row, 1);
  const taxes = finish(merged).taxes;
  const net = sum(taxes.map((row) => row.amount));
  const taxTotal = sum(taxes.map((row) => row.tax));
  const serviceCharge = sum(days.map((day) => day.serviceCharge));
  const rounding = sum(days.map((day) => day.rounding));
  const total = sum([net, serviceCharge, taxTotal]);
  return { taxes, net, serviceCharge, taxTotal, total, rounding, payable: add(total, rounding) };
}

type Building = Omit<ConsolidatedDay, "receipts" | "taxes"> & {
  receipts: Set<string>;
  taxes: Map<string, ConsolidatedTax>;
};

function newDay(series: string, date: string): Building {
  return {
    series,
    date,
    receipts: new Set(),
    taxes: new Map(),
    serviceCharge: ZERO,
    rounding: ZERO,
  };
}

function addTax(
  day: Building,
  row: Omit<ConsolidatedTax, "amount" | "tax"> & { amount: Money; tax: Money },
  sign: 1 | -1,
) {
  const key = `${row.code}\u0000${row.rateBasisPoints}`;
  const existing = day.taxes.get(key) ?? {
    code: row.code,
    kind: row.kind,
    rateBasisPoints: row.rateBasisPoints,
    amount: ZERO,
    tax: ZERO,
  };
  const change = sign === 1 ? add : subtract;
  day.taxes.set(key, {
    ...existing,
    amount: change(existing.amount, row.amount),
    tax: change(existing.tax, row.tax),
  });
}

function finish(day: Building): ConsolidatedDay {
  const receipts = [...day.receipts].sort(compare);
  return {
    series: day.series,
    date: day.date,
    receipts: { first: receipts[0] ?? "", last: receipts.at(-1) ?? "", count: receipts.length },
    taxes: [...day.taxes.values()].sort((a, b) =>
      a.code === b.code ? a.rateBasisPoints - b.rateBasisPoints : compare(a.code, b.code),
    ),
    serviceCharge: day.serviceCharge,
    rounding: day.rounding,
  };
}

/** The receipts an order printed: one, or one per part of a split bill. */
function receiptsOf(order: Order & { closed: NonNullable<Order["closed"]> }): string[] {
  const parts = Object.values(order.split?.closed ?? {}).map((part) => part.receiptNumber);
  return parts.length > 0 ? parts : [order.closed.receiptNumber];
}

/** Receipt numbers in counting order: `KL1-T1-9999` before `KL1-T1-10000`. */
function compare(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

import type { Bill } from "../bill";
import { SALES_CHANNELS, type SalesChannel } from "../country";
import { add, average, type Money, sum, ZERO } from "../money";
import { type Order, type OrderLine, orderBill, orderLineAmount } from "../order";
import type { MeasureUnit } from "../quantity";
import {
  byMethod,
  byTender,
  type MethodTotal,
  type SalesTotals,
  salesTotals,
  type TenderTotal,
} from "./totals";

/** Local dates, `YYYY-MM-DD`, both included. */
export type Period = { from: string; to: string };

export type DayTotal = {
  date: string;
  orders: number;
  subtotal: Money;
  serviceCharge: Money;
  taxTotal: Money;
  total: Money;
};

export type ItemTotal = {
  productId: string;
  name: string;
  /** Set for products sold by weight or length (ADR 0039): `quantity` is thousandths of it. */
  unit?: MeasureUnit;
  /** Pieces sold, or thousandths of `unit`: a product sold both ways has a row for each. */
  quantity: number;
  /** Before discounts. */
  amount: Money;
  discount: Money;
  net: Money;
};

/**
 * Sales over a period of days, for the back office. Like a shift report (ADR
 * 0017), an order counts on the day it closed; payments and refunds count on
 * the day they were taken. Days are the device's local date at the time.
 */
export type SalesReport = Period & {
  sales: SalesTotals;
  /** The average order's total, half up to the sen. */
  averageOrder: Money;
  /** Days with sales, oldest first. */
  days: DayTotal[];
  /** Products sold (voided lines left out), by net amount, highest first. */
  items: ItemTotal[];
  channels: { channel: SalesChannel; orders: number; total: Money }[];
  tenders: TenderTotal[];
  /** Cash rounding on the period's payments. */
  rounding: Money;
  collected: Money;
  refunds: MethodTotal[];
  refunded: Money;
  voids: { count: number; amount: Money };
  discounts: { count: number; amount: Money };
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The local date of an ISO-8601 timestamp written with its offset, as events are. */
export function localDate(iso: string): string {
  return iso.slice(0, 10);
}

/** Builds the report from orders with any activity in the period, in any order. */
export function salesReport(orders: readonly Order[], period: Period): SalesReport {
  if (!DATE.test(period.from) || !DATE.test(period.to) || period.from > period.to) {
    throw new RangeError("A period is two dates, YYYY-MM-DD, the first not after the second");
  }
  const within = (at: string) => {
    const date = localDate(at);
    return date >= period.from && date <= period.to;
  };
  const sold = orders
    .filter((order): order is ClosedOrder => order.closed !== undefined && within(order.closed.at))
    .sort((a, b) => a.closed.at.localeCompare(b.closed.at));
  const bills = sold.map(orderBill);
  const payments = orders.flatMap((order) => order.payments).filter((p) => within(p.at));
  const refunds = orders.flatMap((order) => order.refunds).filter((r) => within(r.at));
  const voided = sold.flatMap((order) => order.lines.filter((line) => line.voided));
  const tenders = byTender(payments);
  const closedOn = (order: ClosedOrder) => localDate(order.closed.at);
  const billsOf = (pick: (order: ClosedOrder) => boolean) =>
    bills.filter((_, index) => pick(sold[index] as ClosedOrder));

  const days = [...new Set(sold.map(closedOn))].map((date): DayTotal => {
    const ofDay = billsOf((order) => closedOn(order) === date);
    const total = (pick: (bill: Bill) => Money) => sum(ofDay.map(pick));
    return {
      date,
      orders: ofDay.length,
      subtotal: total((bill) => bill.subtotal),
      serviceCharge: total((bill) => bill.serviceCharge),
      taxTotal: total((bill) => bill.taxTotal),
      total: total((bill) => bill.total),
    };
  });
  const channels = SALES_CHANNELS.map((channel) => {
    const ofChannel = billsOf((order) => order.channel === channel);
    return { channel, orders: ofChannel.length, total: sum(ofChannel.map((bill) => bill.total)) };
  }).filter((row) => row.orders > 0);

  const items = new Map<string, ItemTotal>();
  sold.forEach((order, index) => {
    const lines = new Map(order.lines.map((line) => [line.lineId, line]));
    for (const billLine of (bills[index] as Bill).lines) {
      const line = lines.get(billLine.id) as OrderLine;
      const key = `${line.productId}\u0000${line.name}\u0000${line.unit ?? ""}`;
      const row = items.get(key) ?? {
        productId: line.productId,
        name: line.name,
        ...(line.unit && { unit: line.unit }),
        quantity: 0,
        amount: ZERO,
        discount: ZERO,
        net: ZERO,
      };
      items.set(key, {
        ...row,
        quantity: row.quantity + line.quantity,
        amount: add(row.amount, billLine.amount),
        discount: add(row.discount, billLine.discount),
        net: add(row.net, billLine.net),
      });
    }
  });

  const refundTotals = byMethod(refunds);
  const totals = salesTotals(bills);
  return {
    from: period.from,
    to: period.to,
    sales: totals,
    averageOrder: average(totals.total, totals.orders),
    days,
    // By name, then by net amount: equal amounts stay in name order.
    items: [...items.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .sort((a, b) => b.net - a.net),
    channels,
    tenders,
    rounding: sum(payments.map((payment) => payment.rounding)),
    collected: sum(tenders.map((row) => row.amount)),
    refunds: refundTotals,
    refunded: sum(refundTotals.map((row) => row.amount)),
    voids: { count: voided.length, amount: sum(voided.map(orderLineAmount)) },
    discounts: {
      count: bills.filter((bill) => bill.discountTotal > 0).length,
      amount: sum(bills.map((bill) => bill.discountTotal)),
    },
  };
}

type ClosedOrder = Order & { closed: NonNullable<Order["closed"]> };

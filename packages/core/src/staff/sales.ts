import type { BillLine } from "../bill";
import { add, type Money, subtract, ZERO } from "../money";
import { billableLines, type Order, type OrderLine, type OrderRefund, orderBill } from "../order";
import { localDate, type Period } from "../report/sales";

/**
 * One staff member's sales over a period (ADR 0034), for commission and payroll exports. Like
 * the sales report, a line counts on the day its order closed, and a refund on the day it was
 * given. Amounts are in sen.
 */
export type StaffSales = {
  staffId: string;
  /** Orders closed in the period with at least one line credited to this staff member. */
  orders: number;
  /** Items sold: pieces, and one for each line sold by weight or length (ADR 0039). */
  quantity: number;
  /** Before discounts. */
  amount: Money;
  /** Line discounts and each line's share of bill discounts. */
  discount: Money;
  /** After discounts; includes SST when prices include it (like the sales report's items). */
  net: Money;
  /** The SST on `net`. */
  tax: Money;
  refundedQuantity: number;
  /** Given back for this staff member's lines, measured like `net`. */
  refunded: Money;
  refundedTax: Money;
  /** `net` less `refunded`. */
  sales: Money;
  /** `sales` without SST, whether prices include it or not. */
  salesExTax: Money;
};

/** Who is credited with a line's sale: the staff member set on it, else who added it. */
export function sellerOf(line: OrderLine): string {
  return line.soldBy ?? line.added.by;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Sales per staff member from orders with any activity in the period, in any order. Each line's
 * figures come from the order's bill, so bill discounts are already shared across lines by
 * `allocate` and the rows add up to the sales report. Voided and moved lines are left out.
 * Service charge isn't credited to anyone.
 */
export function salesByStaff(orders: readonly Order[], period: Period): StaffSales[] {
  if (!DATE.test(period.from) || !DATE.test(period.to) || period.from > period.to) {
    throw new RangeError("A period is two dates, YYYY-MM-DD, the first not after the second");
  }
  const within = (at: string) => localDate(at) >= period.from && localDate(at) <= period.to;
  const rows = new Map<string, StaffSales>();
  const rowOf = (staffId: string) => {
    const row = rows.get(staffId) ?? empty(staffId);
    rows.set(staffId, row);
    return row;
  };

  for (const order of orders) {
    const bill = orderBill(order);
    const sellers = new Map(order.lines.map((line) => [line.lineId, sellerOf(line)]));
    const measured = new Set(order.lines.filter((line) => line.unit).map((line) => line.lineId));
    const inclusive = order.pricing === "inclusive";
    const exTax = (net: Money, tax: Money) => (inclusive ? subtract(net, tax) : net);

    if (order.closed && within(order.closed.at)) {
      const credited = new Set<string>();
      for (const line of billableLines(order)) {
        const billLine = bill.lines.find((candidate) => candidate.id === line.lineId) as BillLine;
        const row = rowOf(sellerOf(line));
        credited.add(row.staffId);
        row.quantity += itemsOf(line);
        row.amount = add(row.amount, billLine.amount);
        row.discount = add(row.discount, billLine.discount);
        row.net = add(row.net, billLine.net);
        row.tax = add(row.tax, billLine.tax);
        row.sales = add(row.sales, billLine.net);
        row.salesExTax = add(row.salesExTax, exTax(billLine.net, billLine.tax));
      }
      for (const staffId of credited) rowOf(staffId).orders += 1;
    }

    for (const refund of order.refunds.filter((candidate) => within(candidate.at))) {
      for (const line of refundedLines(order, refund, bill.lines)) {
        const row = rowOf(sellers.get(line.lineId) as string);
        // Part of a weight given back is one item given back.
        row.refundedQuantity += measured.has(line.lineId) ? 1 : line.quantity;
        row.refunded = add(row.refunded, line.net);
        row.refundedTax = add(row.refundedTax, line.tax);
        row.sales = subtract(row.sales, line.net);
        row.salesExTax = subtract(row.salesExTax, exTax(line.net, line.tax));
      }
    }
  }

  return [...rows.values()]
    .sort((a, b) => (a.staffId < b.staffId ? -1 : 1))
    .sort((a, b) => b.sales - a.sales);
}

/** How many items a line counts as: its pieces, or one when sold by weight or length. */
function itemsOf(line: OrderLine): number {
  return line.unit ? 1 : line.quantity;
}

type Refunded = { lineId: string; quantity: number; net: Money; tax: Money };

/**
 * The lines a refund gave back. Refunds carry their lines (ADR 0025); ones written before that
 * name whole lines (`lineIds`) or none, meaning the whole order, and count each line in full.
 */
function refundedLines(order: Order, refund: OrderRefund, bill: readonly BillLine[]): Refunded[] {
  if (refund.lines) return refund.lines;
  const named = refund.lineIds && new Set(refund.lineIds);
  return billableLines(order)
    .filter((line) => !named || named.has(line.lineId))
    .map((line) => {
      const billLine = bill.find((candidate) => candidate.id === line.lineId) as BillLine;
      return { lineId: line.lineId, quantity: line.quantity, net: billLine.net, tax: billLine.tax };
    });
}

function empty(staffId: string): StaffSales {
  return {
    staffId,
    orders: 0,
    quantity: 0,
    amount: ZERO,
    discount: ZERO,
    net: ZERO,
    tax: ZERO,
    refundedQuantity: 0,
    refunded: ZERO,
    refundedTax: ZERO,
    sales: ZERO,
    salesExTax: ZERO,
  };
}

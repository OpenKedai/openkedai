import type { TaxSummary } from "../bill";
import type { OrderRefunded, RefundLine } from "../events";
import { add, apportion, type Money, subtract, sum, ZERO } from "../money";
import { orderBill } from "./bill";
import { billableLines } from "./lines";
import type { Order } from "./types";

/** Units of one line to refund. */
export type RefundRequest = { lineId: string; quantity: number };

type Taken = { quantity: number; net: Money; tax: Money; serviceCharge: Money };

/** What earlier refunds already gave back of each line. */
function refundedSoFar(order: Order): Map<string, Taken> {
  const taken = new Map<string, Taken>();
  for (const refund of order.refunds) {
    for (const line of refund.lines ?? []) {
      const so = taken.get(line.lineId) ?? {
        quantity: 0,
        net: ZERO,
        tax: ZERO,
        serviceCharge: ZERO,
      };
      taken.set(line.lineId, {
        quantity: so.quantity + line.quantity,
        net: add(so.net, line.net),
        tax: add(so.tax, line.tax),
        serviceCharge: add(so.serviceCharge, line.serviceCharge),
      });
    }
  }
  return taken;
}

/** Units of each line sold on the order and not refunded yet, by line id. */
export function refundableQuantities(order: Order): Map<string, number> {
  const taken = refundedSoFar(order);
  return new Map(
    billableLines(order).map((line) => [
      line.lineId,
      line.quantity - (taken.get(line.lineId)?.quantity ?? 0),
    ]),
  );
}

/**
 * The amounts to give back for units of lines (ADR 0025): each line's share of what the
 * customer paid for it after discounts, its tax and its service charge, by units. A line's
 * last units take exactly what is left of it, so refunds add up to the sale to the sen.
 */
export function refundLines(order: Order, requests: readonly RefundRequest[]): RefundLine[] {
  const bill = orderBill(order);
  const taken = refundedSoFar(order);
  const inclusive = order.pricing === "inclusive";
  return requests
    .filter((request) => request.quantity > 0)
    .map((request) => {
      const billLine = bill.lines.find((line) => line.id === request.lineId);
      const sold = order.lines.find((line) => line.lineId === request.lineId)?.quantity ?? 0;
      const so = taken.get(request.lineId) ?? {
        quantity: 0,
        net: ZERO,
        tax: ZERO,
        serviceCharge: ZERO,
      };
      const left = sold - so.quantity;
      if (!billLine || !Number.isSafeInteger(request.quantity) || request.quantity > left) {
        throw new RangeError(`Only ${Math.max(left, 0)} of line ${request.lineId} can be refunded`);
      }
      const weights = [request.quantity, left - request.quantity];
      const share = (whole: Money, given: Money) =>
        // biome-ignore lint/style/noNonNullAssertion: two weights, two shares
        apportion(subtract(whole, given), weights)[0]!;
      const tax = share(billLine.tax, so.tax);
      const base = share(
        inclusive ? subtract(billLine.net, billLine.tax) : billLine.net,
        inclusive ? subtract(so.net, so.tax) : so.net,
      );
      return {
        lineId: request.lineId,
        quantity: request.quantity,
        net: inclusive ? add(base, tax) : base,
        tax,
        serviceCharge: share(billLine.serviceCharge, so.serviceCharge),
      };
    });
}

/** What refund lines add up to: net, service charge, and tax when prices exclude it. */
export function refundTotal(order: Order, lines: readonly RefundLine[]): Money {
  const inclusive = order.pricing === "inclusive";
  return sum(lines.map((line) => sum([line.net, line.serviceCharge, inclusive ? ZERO : line.tax])));
}

/** A refund's tax per code (for credit and refund notes), in the order's code order. */
export function refundTaxes(order: Order, refund: Pick<OrderRefunded, "lines">): TaxSummary[] {
  const inclusive = order.pricing === "inclusive";
  const codes = orderBill(order).taxes;
  const codeOf = new Map(order.lines.map((line) => [line.lineId, line.tax.code]));
  return codes.flatMap((code): TaxSummary[] => {
    const lines = (refund.lines ?? []).filter((line) => codeOf.get(line.lineId) === code.code);
    if (lines.length === 0) return [];
    const tax = sum(lines.map((line) => line.tax));
    const net = sum(lines.map((line) => line.net));
    return [{ ...code, taxableAmount: inclusive ? subtract(net, tax) : net, tax }];
  });
}

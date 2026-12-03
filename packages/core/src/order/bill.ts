import { type Bill, type BillLineInput, calculateBill, lineAmount } from "../bill";
import type { TaxCode } from "../country";
import type { Money } from "../money";
import { balanceDue } from "../tender";
import { billableLines } from "./lines";
import type { Order, OrderLine } from "./types";

/**
 * Totals an order: its lines that are not voided or moved away, with the settings captured
 * on the order.
 */
export function orderBill(order: Order): Bill {
  const lines = billableLines(order);
  return calculateBill(
    {
      pricing: order.pricing,
      serviceChargeBasisPoints: order.serviceChargeBasisPoints,
      serviceChargeBase: order.serviceChargeBase,
      ...(order.billDiscount && { billDiscount: order.billDiscount }),
      lines: lines.map(billLineOf),
    },
    taxCodesOf(order),
  );
}

/** A line's amount before discounts (unit price × quantity + modifiers), voided or not. */
export function orderLineAmount(line: OrderLine): Money {
  return lineAmount(billLineOf(line));
}

function billLineOf(line: OrderLine): BillLineInput {
  return {
    id: line.lineId,
    unitPrice: line.unitPrice,
    quantity: line.quantity,
    ...(line.unit !== undefined && { unit: line.unit }),
    modifiers: line.modifiers,
    taxCode: line.tax.code,
    serviceCharge: line.serviceCharge,
    ...(line.discount && { discount: line.discount }),
  };
}

/** What is still owed on the order after its payments. */
export function orderBalance(order: Order): Money {
  return balanceDue(orderBill(order).total, order.payments);
}

/** The tax codes snapshotted on the order's lines, in order of first use. */
function taxCodesOf(order: Order): TaxCode[] {
  const codes = new Map<string, TaxCode>();
  for (const { tax } of order.lines) {
    if (!codes.has(tax.code)) codes.set(tax.code, { ...tax, name: tax.code });
  }
  return [...codes.values()];
}

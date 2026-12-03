import type { Bill } from "../bill";
import type { SalesChannel } from "../country";
import type { PaymentMethod } from "../events";
import {
  appliesTo,
  type ReceiptBlock,
  type ResolvedReceiptBlock,
  resolveReceiptBlocks,
} from "../extras";
import {
  type BasisPoints,
  type CurrencyFormat,
  formatMoney,
  type Money,
  sum,
  ZERO,
} from "../money";
import {
  billableLines,
  type Order,
  type OrderLine,
  orderBalance,
  orderBill,
  orderParts,
} from "../order";
import { type MeasureUnit, splitUnitsOf } from "../quantity";
import { receiptCodeFor } from "./receipt-code";

/** The outlet details a receipt shows. */
export type ReceiptOutlet = {
  name: string;
  address: string;
  phone: string;
  receiptHeader: string;
  receiptFooter: string;
  /** SST registration number; null when the outlet is not registered. */
  taxRegistrationNumber: string | null;
};

export type ReceiptLine = {
  lineId: string;
  name: string;
  /** Pieces, or thousandths of `unit` for a line sold by weight or length (ADR 0039). */
  quantity: number;
  /** Set only for a measured line, with `unitPrice`: the receipt prints `0.346 kg x RM12.90/kg`. */
  unit?: MeasureUnit;
  /** The price per unit of a measured line. */
  unitPrice?: Money;
  modifiers: string[];
  note?: string;
  /** Line amount before discounts. */
  amount: Money;
  discount: Money;
  /** A share of a shared item on a split bill's receipt, e.g. 1 of 3 (ADR 0025). */
  portion?: { units: number; of: number };
};

/**
 * Everything a receipt shows, in display order, with amounts still in sen.
 * Screens and printer layouts format it; nothing is computed twice.
 */
export type Receipt = {
  outletName: string;
  outletAddress: string;
  outletPhone: string;
  header: string;
  footer: string;
  /** SST registration number; absent when the outlet is not registered. */
  taxRegistrationNumber?: string;
  receiptNumber?: string;
  /**
   * The receipt code to print as a barcode (ADR 0042), from the receipt number and `issuedAt`;
   * absent on a bill, when not asked for, or when the number can't be coded.
   */
  receiptCode?: string;
  /** The bill printed for checking before paying: not a receipt, and shows what is due. */
  bill?: { balance: Money };
  /** One part of a split bill (ADR 0025); its amounts are the part's. */
  part?: {
    number: number;
    count: number;
    by: "items" | "equal" | "amount";
    seat?: number;
    /** The whole bill's total. */
    billTotal: Money;
  };
  issuedAt: string;
  staffName: string;
  channel: SalesChannel;
  tableNumber?: string;
  lines: ReceiptLine[];
  subtotal: Money;
  discountTotal: Money;
  serviceCharge: { rateBasisPoints: BasisPoints; amount: Money };
  taxes: { code: string; rateBasisPoints: BasisPoints; taxableAmount: Money; tax: Money }[];
  pricesIncludeTax: boolean;
  total: Money;
  /** Cash rounding adjustment across all cash payments. */
  rounding: Money;
  /** What the customer paid in total: total + rounding. */
  totalPaid: Money;
  tenders: {
    paymentId: string;
    method: PaymentMethod;
    /** An extra payment type's name, e.g. "GrabPay", shown instead of the method. */
    name?: string;
    amount: Money;
    tendered?: Money;
    reference?: string;
    /** A card payment's approval code, brand and last 4 digits, when known (M12). */
    authCode?: string;
    cardBrand?: string;
    last4?: string;
  }[];
  change: Money;
  /** Reserved for the LHDN MyInvois e-invoice request QR (a later milestone). */
  eInvoiceQr: string | null;
  /** Order fields marked for the receipt (ADR 0018); absent when none. */
  fields?: { label: string; value: string }[];
  /** Plugin receipt blocks for the foot of the receipt, ready to print; absent when none. */
  blocks?: ResolvedReceiptBlock[];
};

/** Receipt blocks to add, and how to fill their placeholders. */
export type ReceiptExtras = {
  receiptBlocks: readonly ReceiptBlock[];
  /** Language for block text, e.g. `ms`; English when a block has no text for it. */
  language: string;
  currency: CurrencyFormat;
};

/** What to print: a part of a split bill, and a bill to check instead of a receipt. */
export type ReceiptOptions = {
  partId?: string;
  bill?: boolean;
  /** Add the receipt code (ADR 0042), the device's "Barcode on receipts" setting. */
  code?: boolean;
};

export function buildReceipt(
  order: Order,
  outlet: ReceiptOutlet,
  staffNames: ReadonlyMap<string, string>,
  extras?: ReceiptExtras,
  options: ReceiptOptions = {},
): Receipt {
  const bill: Bill = orderBill(order);
  const parts = orderParts(order);
  const part = options.partId ? parts.find((entry) => entry.partId === options.partId) : undefined;
  if (options.partId && !part) throw new Error(`Order ${order.id} has no part ${options.partId}`);
  const payments = part
    ? order.payments.filter((payment) => payment.partId === part.partId)
    : order.payments;
  const figures = part ?? { ...bill, rounding: sum(payments.map((payment) => payment.rounding)) };
  const closed = part ? part.closed : order.closed;
  const receiptNumber =
    options.bill || !closed
      ? undefined
      : part
        ? `${closed.receiptNumber}/${part.number}`
        : closed.receiptNumber;
  const issuedAt = options.bill
    ? (order.billPrinted?.at ?? order.opened.at)
    : (closed?.at ?? order.opened.at);
  // The code's date is the close event's local date, as the receipt shows it (ADR 0042).
  const receiptCode =
    options.code && receiptNumber ? receiptCodeFor(receiptNumber, issuedAt) : null;
  const fields = (order.fields ?? [])
    .filter((field) => field.receipt)
    .map(({ label, value }) => ({ label, value }));
  const blocks = extras
    ? resolveReceiptBlocks(
        extras.receiptBlocks.filter((block) => appliesTo(block, order.channel)),
        extras.language,
        {
          receiptNumber: receiptNumber ?? "",
          outletName: outlet.name,
          total: formatMoney(figures.total, extras.currency),
          totalSen: String(figures.total),
          date: issuedAt.slice(0, 10),
        },
      )
    : [];
  return {
    outletName: outlet.name,
    outletAddress: outlet.address,
    outletPhone: outlet.phone,
    header: outlet.receiptHeader,
    footer: outlet.receiptFooter,
    ...(outlet.taxRegistrationNumber && { taxRegistrationNumber: outlet.taxRegistrationNumber }),
    ...(receiptNumber && { receiptNumber }),
    ...(receiptCode && { receiptCode }),
    ...(options.bill && { bill: { balance: part ? part.balance : orderBalance(order) } }),
    ...(part &&
      order.split && {
        part: {
          number: part.number,
          count: parts.length,
          by: order.split.by,
          ...(part.seat !== undefined && { seat: part.seat }),
          billTotal: bill.total,
        },
      }),
    issuedAt,
    staffName: staffNames.get(closed?.by ?? order.opened.by) ?? "",
    channel: order.channel,
    ...(order.tableNumber && { tableNumber: order.tableNumber }),
    lines: part && part.lines.length > 0 ? partLines(order, part.lines) : wholeLines(order, bill),
    subtotal: figures.itemsTotal,
    discountTotal: figures.discountTotal,
    serviceCharge: {
      rateBasisPoints: order.serviceChargeBasisPoints,
      amount: figures.serviceCharge,
    },
    taxes: figures.taxes.map(({ code, rateBasisPoints, taxableAmount, tax }) => ({
      code,
      rateBasisPoints,
      taxableAmount,
      tax,
    })),
    pricesIncludeTax: order.pricing === "inclusive",
    total: figures.total,
    rounding: figures.rounding,
    totalPaid: sum([figures.total, figures.rounding]),
    tenders: payments.map((payment) => ({
      paymentId: payment.paymentId,
      method: payment.method,
      ...(payment.tender && { name: payment.tender.name }),
      amount: payment.amount,
      ...(payment.tendered !== undefined && { tendered: payment.tendered }),
      ...(payment.reference && { reference: payment.reference }),
      ...(payment.authCode && { authCode: payment.authCode }),
      ...(payment.cardBrand && { cardBrand: payment.cardBrand }),
      ...(payment.last4 && { last4: payment.last4 }),
    })),
    change: sum(payments.map((payment) => payment.change ?? ZERO)),
    eInvoiceQr: null,
    ...(fields.length > 0 && { fields }),
    ...(blocks.length > 0 && { blocks }),
  };
}

function lineDetails(line: OrderLine) {
  return {
    lineId: line.lineId,
    name: line.name,
    ...(line.unit && { unit: line.unit, unitPrice: line.unitPrice }),
    modifiers: line.modifiers.map((modifier) => modifier.name),
    ...(line.note && { note: line.note }),
  };
}

/** Every line on the bill, at its amount. */
function wholeLines(order: Order, bill: Bill): ReceiptLine[] {
  // orderBill() prices exactly the order's billable lines, in order.
  return billableLines(order).map((line, index) => {
    // biome-ignore lint/style/noNonNullAssertion: one bill line per billable line
    const billLine = bill.lines[index]!;
    return {
      ...lineDetails(line),
      quantity: line.quantity,
      amount: billLine.amount,
      discount: billLine.discount,
    };
  });
}

/** An items split part's share of each line: its units, or its share of a shared item. */
function partLines(
  order: Order,
  shares: readonly { lineId: string; units: number; of: number; amount: Money; discount: Money }[],
): ReceiptLine[] {
  return shares.map((share) => {
    // biome-ignore lint/style/noNonNullAssertion: a part only holds the order's own lines
    const line = order.lines.find((candidate) => candidate.lineId === share.lineId)!;
    // A measured line is one split unit (ADR 0039): a part has all of its weight, or a share.
    const byUnit = share.of === splitUnitsOf(line);
    return {
      ...lineDetails(line),
      quantity: byUnit && !line.unit ? share.units : line.quantity,
      ...(!byUnit && { portion: { units: share.units, of: share.of } }),
      amount: share.amount,
      discount: share.discount,
    };
  });
}

import type { BillLine, TaxSummary } from "../bill";
import { add, apportion, type Money, subtract, sum } from "../money";
import { orderBill } from "./bill";
import type { Order, OrderSplitState, Stamp } from "./types";

/** One part's share of a line, in an items split. */
export type PartLine = {
  lineId: string;
  /** This part's units of the line's `of` (see `OrderSplit`). */
  units: number;
  of: number;
  /** Before discounts. */
  amount: Money;
  discount: Money;
  /** After discounts; includes tax when prices are inclusive. */
  net: Money;
  tax: Money;
  serviceCharge: Money;
};

/**
 * One part of a split bill (ADR 0025), with the same totals a bill has. The parts of an
 * order always add up exactly to its bill: every total, and tax per code.
 */
export type BillPart = {
  partId: string;
  /** 1, 2, 3…: printed with the receipt number. */
  number: number;
  seat?: number;
  /** An items split's share of each line; empty for equal and amount splits. */
  lines: PartLine[];
  itemsTotal: Money;
  discountTotal: Money;
  subtotal: Money;
  serviceCharge: Money;
  taxes: TaxSummary[];
  taxTotal: Money;
  total: Money;
  /** Cash rounding on this part's payments. */
  rounding: Money;
  paid: Money;
  /** total + rounding − paid. */
  balance: Money;
  closed?: Stamp & { receiptNumber: string; shiftId?: string };
};

/** The parts of a split order with what each owes, or `[]` when the order isn't split. */
export function orderParts(order: Order): BillPart[] {
  const { split } = order;
  if (!split) return [];
  const bill = orderBill(order);
  const inclusive = order.pricing === "inclusive";
  const shares =
    split.by === "items"
      ? itemShares(split, bill.lines, bill.taxes, inclusive)
      : wholeShares(split, bill, inclusive);

  return split.parts.map((part, index) => {
    // biome-ignore lint/style/noNonNullAssertion: one share per part
    const share = shares[index]!;
    const payments = order.payments.filter((payment) => payment.partId === part.partId);
    const rounding = sum(payments.map((payment) => payment.rounding));
    const paid = sum(payments.map((payment) => payment.amount));
    const closed = split.closed[part.partId];
    return {
      partId: part.partId,
      number: index + 1,
      ...("seat" in part && part.seat !== undefined && { seat: part.seat }),
      ...share,
      rounding,
      paid,
      balance: subtract(add(share.total, rounding), paid),
      ...(closed && { closed }),
    };
  });
}

type Share = Omit<
  BillPart,
  "partId" | "number" | "seat" | "rounding" | "paid" | "balance" | "closed"
>;

/** What a part pays per tax code: the amount taxed (without the tax) and the tax. */
type CodeShare = { taxable: Money; tax: Money };

function shareOf(
  codes: readonly TaxSummary[],
  byCode: readonly CodeShare[],
  serviceCharge: Money,
  discountTotal: Money,
  lines: PartLine[],
  inclusive: boolean,
): Share {
  const taxes = codes.map((code, index) => {
    // biome-ignore lint/style/noNonNullAssertion: one share per code
    const { taxable, tax } = byCode[index]!;
    return { ...code, taxableAmount: taxable, tax };
  });
  const taxTotal = sum(taxes.map((entry) => entry.tax));
  const taxable = sum(taxes.map((entry) => entry.taxableAmount));
  const subtotal = inclusive ? add(taxable, taxTotal) : taxable;
  return {
    lines,
    itemsTotal: add(subtotal, discountTotal),
    discountTotal,
    subtotal,
    serviceCharge,
    taxes,
    taxTotal,
    total: add(add(taxable, taxTotal), serviceCharge),
  };
}

/**
 * Items split: each line's discount, taxable amount, tax and service charge are divided
 * between the parts that have units of it, by those units (largest remainder), so each
 * line's shares add up to the line.
 */
function itemShares(
  split: Extract<OrderSplitState, { by: "items" }>,
  billLines: readonly BillLine[],
  codes: readonly TaxSummary[],
  inclusive: boolean,
): Share[] {
  const partLines: PartLine[][] = split.parts.map(() => []);
  for (const line of billLines) {
    const holders = split.parts.flatMap((part, index) =>
      part.lines
        .filter((entry) => entry.lineId === line.id)
        .map((entry) => ({ index, units: entry.units, of: entry.of })),
    );
    const units = holders.map((holder) => holder.units);
    const taxable = inclusive ? subtract(line.net, line.tax) : line.net;
    const discounts = apportion(line.discount, units);
    const bases = apportion(taxable, units);
    const taxes = apportion(line.tax, units);
    const charges = apportion(line.serviceCharge, units);
    holders.forEach((holder, i) => {
      // biome-ignore lint/style/noNonNullAssertion: apportion() gives one share per holder
      const [discount, base, tax, charge] = [discounts[i]!, bases[i]!, taxes[i]!, charges[i]!];
      const net = inclusive ? add(base, tax) : base;
      partLines[holder.index]?.push({
        lineId: line.id,
        units: holder.units,
        of: holder.of,
        amount: add(net, discount),
        discount,
        net,
        tax,
        serviceCharge: charge,
      });
    });
  }
  const codeOf = new Map(billLines.map((line) => [line.id, line.taxCode]));
  return partLines.map((lines) => {
    // Only the codes this part has items of, in the bill's order.
    const used = codes.filter((code) =>
      lines.some((line) => codeOf.get(line.lineId) === code.code),
    );
    const byCode = used.map((code) => {
      const ofCode = lines.filter((line) => codeOf.get(line.lineId) === code.code);
      const tax = sum(ofCode.map((line) => line.tax));
      const net = sum(ofCode.map((line) => line.net));
      return { taxable: inclusive ? subtract(net, tax) : net, tax };
    });
    const discountTotal = sum(lines.map((line) => line.discount));
    const serviceCharge = sum(lines.map((line) => line.serviceCharge));
    return shareOf(used, byCode, serviceCharge, discountTotal, lines, inclusive);
  });
}

/**
 * Equal and amount splits: the part totals first (equal to the sen, or the amounts and the
 * rest), then the bill's taxable amount and tax per code and its service charge divided to
 * match, part by part (largest remainder), so every part keeps the bill's proportions.
 */
function wholeShares(
  split: Exclude<OrderSplitState, { by: "items" }>,
  bill: ReturnType<typeof orderBill>,
  inclusive: boolean,
): Share[] {
  const count = split.parts.length;
  let totals: Money[];
  if (split.by === "equal")
    totals = apportion(
      bill.total,
      split.parts.map(() => 1),
    );
  else {
    // biome-ignore lint/style/noNonNullAssertion: splitProblem() requires every amount but the last
    const fixed = split.parts.slice(0, -1).map((part) => part.amount!);
    totals = [...fixed, subtract(bill.total, sum(fixed))];
  }
  // Components, in order: taxable per code, tax per code, service charge.
  let remaining: Money[] = [
    ...bill.taxes.map((code) => code.taxableAmount),
    ...bill.taxes.map((code) => code.tax),
    bill.serviceCharge,
  ];
  const components = totals.map((total, index) => {
    if (index === count - 1) return remaining;
    const taken = apportion(total, remaining);
    // biome-ignore lint/style/noNonNullAssertion: one share per component
    remaining = remaining.map((left, i) => subtract(left, taken[i]!));
    return taken;
  });
  const codeCount = bill.taxes.length;
  const subtotals = components.map((parts) => {
    const taxable = sum(parts.slice(0, codeCount));
    return inclusive ? add(taxable, sum(parts.slice(codeCount, 2 * codeCount))) : taxable;
  });
  const discounts = apportion(bill.discountTotal, subtotals);
  // biome-ignore-start lint/style/noNonNullAssertion: components hold taxable and tax per code, then service charge
  return components.map((parts, index) =>
    shareOf(
      bill.taxes,
      bill.taxes.map((_, code) => ({ taxable: parts[code]!, tax: parts[codeCount + code]! })),
      parts[2 * codeCount]!,
      discounts[index]!,
      [],
      inclusive,
    ),
  );
  // biome-ignore-end lint/style/noNonNullAssertion: see above
}

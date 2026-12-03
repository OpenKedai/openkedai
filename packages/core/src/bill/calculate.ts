import type { TaxCode } from "../country";
import {
  add,
  allocate,
  inclusiveTax,
  type Money,
  measuredAmount,
  multiply,
  percentOf,
  subtract,
  sum,
  ZERO,
} from "../money";
import { MAX_MEASURED_QUANTITY } from "../quantity";
import type {
  Bill,
  BillInput,
  BillLine,
  BillLineInput,
  Discount,
  ModifierInput,
  TaxSummary,
} from "./types";

/**
 * Totals a bill, in this order:
 *
 * 1. Line amount = unit price × quantity + modifiers, less any line discount.
 * 2. The bill discount is allocated to lines pro rata (see `allocate`).
 * 3. Tax per code = that code's discounted line total × rate, rounded half up once
 *    per code per bill (extracted from the total when prices are inclusive), then
 *    split across the code's lines.
 * 4. Service charge = service-chargeable lines, before or after their tax, × rate,
 *    half up. Service charge itself is never taxed.
 * 5. Total = discounted subtotal + service charge (+ tax when prices are exclusive).
 *
 * Cash rounding is not part of the bill; it applies only to cash tendered.
 */
export function calculateBill(input: BillInput, taxCodes: readonly TaxCode[]): Bill {
  const codes = new Map(taxCodes.map((code) => [code.code, code]));
  const inclusive = input.pricing === "inclusive";

  const priced = input.lines.map((line) => {
    if (!codes.has(line.taxCode)) throw new Error(`Unknown tax code ${line.taxCode}`);
    const amount = lineAmount(line);
    const discount = line.discount ? discountAmount(line.discount, amount) : ZERO;
    return { line, amount, discount, net: subtract(amount, discount) };
  });

  const afterLineDiscounts = priced.map((entry) => entry.net);
  const billDiscount = input.billDiscount
    ? discountAmount(input.billDiscount, sum(afterLineDiscounts))
    : ZERO;
  const shares = allocate(billDiscount, afterLineDiscounts);

  const lines: BillLine[] = priced.map(({ line, amount, discount }, index) => {
    // allocate() returns exactly one share per part.
    // biome-ignore lint/style/noNonNullAssertion: index is always in range
    const totalDiscount = add(discount, shares[index]!);
    const net = subtract(amount, totalDiscount);
    return {
      id: line.id,
      taxCode: line.taxCode,
      amount,
      discount: totalDiscount,
      net,
      tax: ZERO,
      serviceCharge: ZERO,
    };
  });

  const taxes = taxCodes.flatMap((code): TaxSummary[] => {
    const forCode = lines.filter((line) => line.taxCode === code.code);
    if (forCode.length === 0) return [];
    const nets = forCode.map((line) => line.net);
    const base = sum(nets);
    const rate = code.rateBasisPoints;
    const tax = inclusive ? inclusiveTax(base, rate) : percentOf(base, rate);
    allocate(tax, nets).forEach((share, index) => {
      // biome-ignore lint/style/noNonNullAssertion: one share per line of this code
      forCode[index]!.tax = share;
    });
    const taxableAmount = inclusive ? subtract(base, tax) : base;
    return [{ code: code.code, kind: code.kind, rateBasisPoints: rate, taxableAmount, tax }];
  });
  const taxTotal = sum(taxes.map((entry) => entry.tax));

  const subtotal = sum(lines.map((line) => line.net));
  const afterTax = (input.serviceChargeBase ?? "before_tax") === "after_tax";
  const chargedOn = lines.map((line, index) => {
    if (input.lines[index]?.serviceCharge === false) return ZERO;
    if (inclusive) return afterTax ? line.net : subtract(line.net, line.tax);
    return afterTax ? add(line.net, line.tax) : line.net;
  });
  const serviceCharge = percentOf(sum(chargedOn), input.serviceChargeBasisPoints);
  allocate(serviceCharge, chargedOn).forEach((share, index) => {
    // biome-ignore lint/style/noNonNullAssertion: one share per line
    lines[index]!.serviceCharge = share;
  });

  const beforeTax = add(subtotal, serviceCharge);
  return {
    lines,
    itemsTotal: sum(lines.map((line) => line.amount)),
    discountTotal: sum(lines.map((line) => line.discount)),
    subtotal,
    serviceCharge,
    taxes,
    taxTotal,
    total: inclusive ? beforeTax : add(beforeTax, taxTotal),
  };
}

/**
 * A line's amount before discounts: unit price × quantity + modifiers. A measured line (ADR
 * 0039) is the price per unit × its thousandths, rounded half up once, and its modifiers count
 * once for the line, whatever their `per`.
 */
export function lineAmount(line: BillLineInput): Money {
  assertQuantity(line.quantity, "Quantity");
  if (line.unit !== undefined && line.quantity > MAX_MEASURED_QUANTITY) {
    throw new RangeError(
      `A measured quantity is at most ${MAX_MEASURED_QUANTITY} thousandths, got ${line.quantity}`,
    );
  }
  const modifiers = (line.modifiers ?? []).map((modifier) =>
    modifierAmount(
      line.unit === undefined ? modifier : { ...modifier, per: "line" },
      line.quantity,
    ),
  );
  const items =
    line.unit === undefined
      ? multiply(line.unitPrice, line.quantity)
      : measuredAmount(line.unitPrice, line.quantity);
  const amount = sum([items, ...modifiers]);
  if (amount < 0) throw new RangeError(`Line ${line.id} cannot have a negative amount (${amount})`);
  return amount;
}

function modifierAmount(modifier: ModifierInput, lineQuantity: number): Money {
  const quantity = modifier.quantity ?? 1;
  assertQuantity(quantity, "Modifier quantity");
  const times = modifier.per === "line" ? quantity : quantity * lineQuantity;
  return multiply(modifier.price, times);
}

function assertQuantity(quantity: number, label: string): void {
  if (quantity < 1 || !Number.isInteger(quantity)) {
    throw new RangeError(`${label} must be a whole number of at least 1, got ${quantity}`);
  }
}

/**
 * The amount a discount takes off `base`. A fixed amount larger than `base` is
 * capped at `base` (a RM10 voucher on an RM8 bill takes RM8 off).
 */
function discountAmount(discount: Discount, base: Money): Money {
  if (discount.type === "percent") return percentOf(base, discount.basisPoints);
  if (discount.amount < 0)
    throw new RangeError(`Discount cannot be negative, got ${discount.amount}`);
  return discount.amount > base ? base : discount.amount;
}

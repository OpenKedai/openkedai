import type { PricingMode } from "../bill";
import { add, type BasisPoints, inclusiveTax, type Money, percentOf } from "../money";

/**
 * The price of one on a shelf label or a price check (ADR 0042): as entered when prices include
 * tax; with the tax added (half up, as `calculateBill` taxes a one-line bill) when they don't.
 * Service charge is never on a shelf. `includesTax` is whether there is tax above zero in it.
 */
export function shelfPrice(input: {
  price: Money;
  rateBasisPoints: BasisPoints;
  pricing: PricingMode;
}): { price: Money; tax: Money; includesTax: boolean } {
  const { price, rateBasisPoints } = input;
  const includesTax = rateBasisPoints > 0;
  if (input.pricing === "inclusive") {
    return { price, tax: inclusiveTax(price, rateBasisPoints), includesTax };
  }
  const tax = percentOf(price, rateBasisPoints);
  return { price: add(price, tax), tax, includesTax };
}

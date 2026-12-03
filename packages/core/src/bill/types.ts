import type { ServiceChargeBase, TaxKind } from "../country";
import type { BasisPoints, Money } from "../money";
import type { MeasureUnit } from "../quantity";

/** Whether prices already include tax. Set per outlet and sales channel. */
export type PricingMode = "exclusive" | "inclusive";

export type Discount =
  | { type: "percent"; basisPoints: BasisPoints }
  | { type: "amount"; amount: Money };

export type ModifierInput = {
  price: Money;
  /** How many of this modifier, e.g. 2 extra shots. Defaults to 1. */
  quantity?: number;
  /**
   * `unit` (default): charged for every unit of the item, so two kopi with an
   * extra shot pay for two shots. `line`: charged once for the whole line.
   */
  per?: "unit" | "line";
};

export type BillLineInput = {
  id: string;
  unitPrice: Money;
  /**
   * A whole number of units, at least 1; with `unit`, a whole number of thousandths of it, 1 to
   * `MAX_MEASURED_QUANTITY` (ADR 0039).
   */
  quantity: number;
  /** Sold by weight or length: the line amount is `measuredAmount`, modifiers count once. */
  unit?: MeasureUnit;
  modifiers?: readonly ModifierInput[];
  taxCode: string;
  /** Whether service charge applies to this line. Defaults to true. */
  serviceCharge?: boolean;
  discount?: Discount;
};

export type BillInput = {
  pricing: PricingMode;
  /** 0 when no service charge applies (e.g. takeaway). */
  serviceChargeBasisPoints: BasisPoints;
  /**
   * What service charge is calculated on: the discounted price before tax
   * (default, common in Malaysia) or after tax. Service charge itself is never taxed.
   */
  serviceChargeBase?: ServiceChargeBase;
  lines: readonly BillLineInput[];
  billDiscount?: Discount;
};

export type BillLine = {
  id: string;
  taxCode: string;
  /** unit price × quantity + modifiers. */
  amount: Money;
  /** Line discount plus this line's share of the bill discount. */
  discount: Money;
  /** amount − discount. Includes tax when prices are inclusive. */
  net: Money;
  /**
   * This line's share of its tax code's tax (allocated pro rata by `net`, so the
   * lines of a code sum exactly to that code's tax). Needed for e-invoices.
   */
  tax: Money;
  /**
   * This line's share of the service charge (allocated pro rata by the amount it was charged
   * on, so the lines sum exactly to the bill's). 0 for lines without service charge.
   */
  serviceCharge: Money;
};

export type TaxSummary = {
  code: string;
  kind: TaxKind;
  rateBasisPoints: BasisPoints;
  /** The amount the tax is charged on, excluding the tax itself. */
  taxableAmount: Money;
  tax: Money;
};

export type Bill = {
  lines: BillLine[];
  /** Sum of line amounts before discounts. */
  itemsTotal: Money;
  discountTotal: Money;
  /** Sum of line amounts after discounts. Includes tax when prices are inclusive. */
  subtotal: Money;
  serviceCharge: Money;
  /** One entry per tax code used, in the country pack's order. */
  taxes: TaxSummary[];
  taxTotal: Money;
  /** subtotal + service charge, plus tax when prices are exclusive. */
  total: Money;
};

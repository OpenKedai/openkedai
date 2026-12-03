import {
  amountFromDigits,
  DEFAULT_SCALE_LAYOUT,
  estimateQuantity,
  type MeasureUnit,
  type Money,
  measuredAmount,
  normalizeCode,
  readScaleLabel,
  SCALE_PREFIXES,
  type ScaleRule,
} from "@openkedai/core";

/**
 * Shop settings' scale label rules (ADR 0039): new rules, how a layout and its decimals read,
 * and what a sample label would do at the till. Reading is core's `readScaleLabel`.
 */

export type { ScaleRule };

/** A layout's parts: digits of the item code, whether a price check digit follows, value digits. */
export function layoutParts(layout: string): { item: number; check: boolean; value: number } {
  const match = /^PP(I{1,6})(X?)(V{4,6})C$/.exec(layout);
  return {
    item: match?.[1]?.length ?? 0,
    check: (match?.[2] ?? "") !== "",
    value: match?.[3]?.length ?? 0,
  };
}

/** The most decimals a rule's value may have: price to the sen, weight to the gram. */
export const maxDecimals = (embedded: ScaleRule["embedded"]) => (embedded === "price" ? 2 : 3);

/**
 * A new rule: the first start from 20 to 29 no rule has yet, by weight with grams, in the
 * commonest layout. Undefined when every start has a rule.
 */
export function nextRule(rules: readonly ScaleRule[]): ScaleRule | undefined {
  const prefix = SCALE_PREFIXES.find((candidate) => !rules.some((r) => r.prefix === candidate));
  return prefix && { prefix, embedded: "weight", layout: DEFAULT_SCALE_LAYOUT, decimals: 3 };
}

/** Changing what a rule carries keeps its decimals possible: a price has at most two. */
export function withEmbedded(rule: ScaleRule, embedded: ScaleRule["embedded"]): ScaleRule {
  return {
    ...rule,
    embedded,
    decimals: embedded === rule.embedded ? rule.decimals : maxDecimals(embedded),
  };
}

/** How a rule reads a value of 12345: as money (sen) for a price, thousandths for a weight. */
export function exampleValue(
  rule: Pick<ScaleRule, "embedded" | "decimals">,
): { price: Money } | { quantity: number } {
  const value = 12345;
  return rule.embedded === "price"
    ? { price: amountFromDigits(value, rule.decimals) }
    : { quantity: value * 10 ** (3 - rule.decimals) };
}

type ScaleProduct = {
  name: string;
  price: number;
  unit: MeasureUnit | null;
  scaleCode: number | null;
};

/** What a sample label would do at the till. */
export type SampleReading =
  | { kind: "empty" }
  | { kind: "checkDigit" }
  /** Not 13 digits starting 20 to 29: looked up as a product code. */
  | { kind: "notLabel" }
  /** 20 to 29, but no rule for its start: looked up as a product code. */
  | { kind: "noRule"; prefix: string }
  /** A rule matches, but the value is zero or too much: the till won't read it. */
  | { kind: "noValue" }
  | { kind: "unknown"; itemCode: number; price?: Money; quantity?: number }
  | {
      kind: "weight";
      itemCode: number;
      product: ScaleProduct;
      quantity: number;
      unit: MeasureUnit;
      amount: Money;
    }
  | { kind: "mismatch"; itemCode: number; product: ScaleProduct; quantity: number }
  | { kind: "price"; itemCode: number; product: ScaleProduct; price: Money; estimate?: number };

/**
 * Reads a typed or scanned code as the till would (ADR 0039): its exact barcode or SKU first,
 * which this page doesn't know, then the outlet's rules. The first item with the label's scale
 * code is the one sold, as on the till.
 */
export function readSample(
  text: string,
  rules: readonly ScaleRule[],
  products: readonly ScaleProduct[],
): SampleReading {
  if (text.trim() === "") return { kind: "empty" };
  const normalized = normalizeCode(text);
  if (!normalized.ok)
    return normalized.reason === "checkDigit" ? { kind: "checkDigit" } : { kind: "notLabel" };
  const code = normalized.code;
  if (!/^2\d{12}$/.test(code)) return { kind: "notLabel" };
  const prefix = code.slice(0, 2);
  if (!rules.some((rule) => rule.prefix === prefix)) return { kind: "noRule", prefix };
  const label = readScaleLabel(code, rules);
  if (!label) return { kind: "noValue" };
  const product = products.find((candidate) => candidate.scaleCode === label.itemCode);
  const { itemCode } = label;
  if (label.embedded === "price") {
    if (!product) return { kind: "unknown", itemCode, price: label.price };
    const estimate = product.unit
      ? estimateQuantity(label.price, product.price as Money)
      : undefined;
    return { kind: "price", itemCode, product, price: label.price, ...(estimate && { estimate }) };
  }
  if (!product) return { kind: "unknown", itemCode, quantity: label.quantity };
  if (!product.unit) return { kind: "mismatch", itemCode, product, quantity: label.quantity };
  return {
    kind: "weight",
    itemCode,
    product,
    quantity: label.quantity,
    unit: product.unit,
    amount: measuredAmount(product.price as Money, label.quantity),
  };
}

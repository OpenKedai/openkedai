/**
 * Labels printed by a shop scale (ADR 0039): EAN-13 codes starting 20 to 29 that carry an item
 * code and a price or a weight. An outlet sets rules for the prefixes its scales print; codes
 * starting 040 to 049 (a shop's own product codes) are never read as labels, since no rule can
 * take their prefix.
 */
import { amountFromDigits, type Money, measuredQuantityFor } from "../money";
import { MAX_MEASURED_QUANTITY } from "../quantity";
import { gs1CheckDigit } from "./barcode";

export const SCALE_PREFIXES = ["20", "21", "22", "23", "24", "25", "26", "27", "28", "29"] as const;
export type ScalePrefix = (typeof SCALE_PREFIXES)[number];
export const SCALE_LAYOUTS = ["PPIIIIIVVVVVC", "PPIIIIXVVVVVC", "PPIIIIIIVVVVC"] as const;
export const DEFAULT_SCALE_LAYOUT = "PPIIIIIVVVVVC";
/** The largest item code (PLU) a product's `scaleCode` may hold. */
export const MAX_SCALE_CODE = 999_999;

export type ScaleRule = {
  /** One of SCALE_PREFIXES. */
  prefix: string;
  embedded: "price" | "weight";
  /**
   * 13 letters: `PP` (prefix), 1–6 `I` (item code), an optional `X` (a price check digit, read
   * and ignored), 4–6 `V` (the value) and `C` (the EAN-13 check digit).
   */
  layout: string;
  /** Decimals in the value: price 0–2 (2: sen), weight 0–3 (3: grams). */
  decimals: number;
};

export type ScaleLabel =
  | { code: string; itemCode: number; embedded: "price"; price: Money }
  | { code: string; itemCode: number; embedded: "weight"; quantity: number };

export type ScaleRuleProblem = "prefix" | "embedded" | "layout" | "decimals";

const LAYOUT = /^PP(I{1,6})(X?)(V{4,6})C$/;

/** Why a rule can't be saved, or undefined. */
export function scaleRuleProblem(rule: ScaleRule): ScaleRuleProblem | undefined {
  if (!(SCALE_PREFIXES as readonly string[]).includes(rule.prefix)) return "prefix";
  if (rule.embedded !== "price" && rule.embedded !== "weight") return "embedded";
  if (rule.layout.length !== 13 || !LAYOUT.test(rule.layout)) return "layout";
  const most = rule.embedded === "price" ? 2 : 3;
  if (!Number.isInteger(rule.decimals) || rule.decimals < 0 || rule.decimals > most) {
    return "decimals";
  }
  return undefined;
}

/** Why a set of rules can't be saved: a rule's problem, or "duplicatePrefix". */
export function scaleRulesProblem(
  rules: readonly ScaleRule[],
): ScaleRuleProblem | "duplicatePrefix" | undefined {
  const seen = new Set<string>();
  for (const rule of rules) {
    const problem = scaleRuleProblem(rule);
    if (problem) return problem;
    if (seen.has(rule.prefix)) return "duplicatePrefix";
    seen.add(rule.prefix);
  }
  return undefined;
}

/**
 * Reads a normalised code by the outlet's rules. Null unless it is 13 digits with a good check
 * digit, its first two match a valid rule's prefix (so 040–049 and every non-2x code are never
 * read), and its value is more than zero. Price: value × 10^(2 − decimals) sen. Weight: value ×
 * 10^(3 − decimals) thousandths, at most MAX_MEASURED_QUANTITY. Item code: the I digits as a
 * number, so `01234` is 1234.
 */
export function readScaleLabel(code: string, rules: readonly ScaleRule[]): ScaleLabel | null {
  if (!/^\d{13}$/.test(code)) return null;
  if (gs1CheckDigit(code.slice(0, 12)) !== Number(code[12])) return null;
  const rule = rules.find(
    (candidate) => candidate.prefix === code.slice(0, 2) && !scaleRuleProblem(candidate),
  );
  if (!rule) return null;
  // A rule without a problem matches LAYOUT, and every group takes part (X? as "" when absent).
  const parts = LAYOUT.exec(rule.layout) as RegExpExecArray;
  const items = (parts[1] as string).length;
  const skip = (parts[2] as string).length;
  const digits = (parts[3] as string).length;
  const itemCode = Number(code.slice(2, 2 + items));
  const value = Number(code.slice(2 + items + skip, 2 + items + skip + digits));
  if (value === 0) return null;
  if (rule.embedded === "price") {
    return { code, itemCode, embedded: "price", price: amountFromDigits(value, rule.decimals) };
  }
  const quantity = value * 10 ** (3 - rule.decimals);
  if (quantity > MAX_MEASURED_QUANTITY) return null;
  return { code, itemCode, embedded: "weight", quantity };
}

/**
 * A price label's estimated weight (ADR 0039): price ÷ unitPrice in thousandths, half up.
 * Undefined when the unit price is 0, or the estimate isn't 1 to MAX_MEASURED_QUANTITY.
 */
export function estimateQuantity(price: Money, unitPrice: Money): number | undefined {
  if (unitPrice < 1) return undefined;
  const quantity = measuredQuantityFor(price, unitPrice);
  return quantity >= 1 && quantity <= MAX_MEASURED_QUANTITY ? quantity : undefined;
}

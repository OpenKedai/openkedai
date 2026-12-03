import {
  lineAmount,
  MAX_MEASURED_QUANTITY,
  type MeasureUnit,
  type Money,
  netQuantity,
  type OrderModifier,
  parseQuantity,
  sen,
} from "@openkedai/core";
import { type Modifier, type Product, toOrderModifiers } from "@openkedai/db";

/**
 * Weighing at the till (ADR 0039): the weight typed on the weight sheet, read in the product's
 * unit, net of its tare; and what the line will cost, from core. A product with a `unit` is sold
 * by weight or length, and its line's quantity is thousandths of that unit.
 */

export type WeightProblem = "empty" | "format" | "zero" | "tooMuch" | "belowTare";

export type WeightEntry =
  /** Net thousandths of the product's unit. */
  { ok: true; quantity: number } | { ok: false; reason: WeightProblem };

/** Digits with at most one point or comma: what a decimal keypad can type. */
const DECIMAL = /^(\d*)(?:[.,](\d*))?$/;

/**
 * Typed text in the product's unit (`0.346`, or `0,346` from a keypad that types a comma), less
 * `tare` when `gross` is true (weighed in the container). Says why it can't be used: nothing
 * typed, not a weight (letters, a second point, more than three decimals), zero, more than
 * 1,000 of the unit, or no more than the container.
 */
export function readWeight(text: string, options: { tare: number; gross: boolean }): WeightEntry {
  const typed = text.trim();
  if (typed === "") return { ok: false, reason: "empty" };
  const match = DECIMAL.exec(typed);
  if (!match || (match[1] === "" && (match[2] ?? "") === "") || (match[2] ?? "").length > 3) {
    return { ok: false, reason: "format" };
  }
  const read = parseQuantity(typed);
  if (read === null) {
    // Well formed but refused: all zeros, or past the cap.
    return { ok: false, reason: /[1-9]/.test(typed) ? "tooMuch" : "zero" };
  }
  if (!options.gross || options.tare <= 0) return { ok: true, quantity: read };
  const net = netQuantity(read, options.tare);
  return net === null ? { ok: false, reason: "belowTare" } : { ok: true, quantity: net };
}

/** Whether a product is sold by weight or length. */
export function isMeasured(
  product: Pick<Product, "unit">,
): product is Pick<Product, "unit"> & { unit: MeasureUnit } {
  return product.unit !== null && product.unit !== undefined;
}

/**
 * A measured line's modifiers: charged once for the line (ADR 0039), so written `per: "line"`
 * whatever the option says. Core applies the rule either way; this keeps the event plain.
 */
export function measuredModifiers(modifiers: readonly Modifier[]): OrderModifier[] {
  return toOrderModifiers(modifiers).map((modifier) => ({ ...modifier, per: "line" as const }));
}

/** What the line will cost, from core's `lineAmount`: the weight sheet's live amount. */
export function weighedAmount(
  product: Product,
  quantity: number,
  modifiers: readonly Modifier[],
): Money {
  return lineAmount({
    id: product.id,
    unitPrice: sen(product.price),
    quantity,
    modifiers: isMeasured(product) ? measuredModifiers(modifiers) : toOrderModifiers(modifiers),
    taxCode: product.taxCode,
    ...(isMeasured(product) && { unit: product.unit }),
  });
}

/** A measured quantity outside 1 to 1,000,000 thousandths, or not whole. */
export function assertMeasuredQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_MEASURED_QUANTITY) {
    throw new RangeError(`A measured quantity is 1 to ${MAX_MEASURED_QUANTITY} thousandths`);
  }
}

/**
 * The fields `order.item_added` carries for a product sold by weight or length: its unit, the
 * tare taken off (when any) and its modifiers once per line. Nothing for a product sold by the
 * piece. Throws a `RangeError` for a measured quantity out of range.
 */
export function measuredLine(
  product: Product,
  quantity: number,
  modifiers: readonly Modifier[],
  tare?: number,
): { unit?: MeasureUnit; tare?: number; modifiers: OrderModifier[] } {
  if (!isMeasured(product)) return { modifiers: toOrderModifiers(modifiers) };
  assertMeasuredQuantity(quantity);
  return {
    unit: product.unit,
    modifiers: measuredModifiers(modifiers),
    ...(tare !== undefined && tare > 0 && { tare }),
  };
}

/**
 * Whether a weighed item goes on to the item sheet after its weight: on a shop's register when an
 * option must be chosen (as a scan does), on a café's when it has options at all (as a tap does).
 */
export function choosesAfterWeighing(
  product: Pick<Product, "modifierGroupIds">,
  groups: readonly { id: string; minSelect: number }[],
  retail: boolean,
): boolean {
  return groups.some(
    (group) => product.modifierGroupIds.includes(group.id) && (!retail || group.minSelect > 0),
  );
}

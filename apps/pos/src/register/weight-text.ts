import { formatQuantity, type MeasureUnit, type Money, sen } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import type { Translate } from "@openkedai/i18n";
import type { ScaleEntry } from "../pos/scale";

/** Words for items sold by weight or length on screen (ADR 0039); symbols stay `kg`, `l`, `m`. */

type UnitPrice = (amount: Money, unit: MeasureUnit) => string;

/** Why a typed or read weight can't be used, in words. */
export function weightProblem(t: Translate, entry: ScaleEntry, unit: MeasureUnit): string | null {
  return entry.ok ? null : t(`weigh.error.${entry.reason}`, { unit });
}

/** "RM12.90/kg" for a product sold by weight or length, its price otherwise. */
export function productPriceText(
  product: Pick<Product, "price" | "unit">,
  money: (amount: Money) => string,
  unitPrice: UnitPrice,
): string {
  return product.unit ? unitPrice(sen(product.price), product.unit) : money(sen(product.price));
}

/** "0.346 kg × RM12.90/kg" under a measured line; null for a line of pieces. */
export function measureText(
  line: { quantity: number; unit?: MeasureUnit | undefined; unitPrice: Money },
  unitPrice: UnitPrice,
): string | null {
  if (!line.unit) return null;
  return `${formatQuantity(line.quantity, line.unit)} × ${unitPrice(line.unitPrice, line.unit)}`;
}

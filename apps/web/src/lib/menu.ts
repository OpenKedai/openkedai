import type { MeasureUnit } from "@openkedai/core";
import { queryOptions } from "@tanstack/react-query";
import { get } from "./api";
import type { Currency } from "./format";

export type Category = { id: string; name: string; color: string | null; sortOrder: number };
export type Product = {
  id: string;
  categoryId: string | null;
  name: string;
  price: number;
  taxCode: string;
  serviceCharge: boolean;
  sendToKitchen: boolean;
  sortOrder: number;
  modifierGroupIds: string[];
  /** Up to 40 characters, unique per shop without case (ADR 0038). */
  sku: string | null;
  /** Normalised by the hub (a UPC-A comes back as 13 digits), sorted. */
  barcodes: string[];
  /** "Price at sale": the till asks for the price; `price` is a suggestion. */
  openPrice: boolean;
  /** Sold by weight or length (ADR 0039): `price` is per unit; null: by the piece. */
  unit: MeasureUnit | null;
  /** Thousandths of `unit` taken off a reading made with the container. */
  tare: number;
  /** The shop scale's item code (PLU), 1 to 999,999, unique among active items. */
  scaleCode: number | null;
  /** ADR 0040: shows stock, warns and is on the stock pages. */
  trackStock: boolean;
  /** Thousandths of the item's unit (or of a piece); at or below it the item is low. */
  lowStock: number | null;
  /** The item this one is a variant of (one level only). */
  parentId: string | null;
  /** The variant's name in the choice at the till: "Red / L". */
  variantLabel: string | null;
  /** In sen, kept on the hub only (per piece, or per unit); null: none. */
  cost: number | null;
};
export type Modifier = { id: string; name: string; price: number; per: "unit" | "line" };
export type ModifierGroup = {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  modifiers: Modifier[];
};
export type TaxCode = {
  code: string;
  name: string;
  /** The name in other languages, from the country pack: show it with `taxName`. */
  names?: Record<string, string>;
  kind: string;
  rateBasisPoints: number;
};

export type MenuData = {
  categories: Category[];
  products: Product[];
  modifierGroups: ModifierGroup[];
  taxCodes: TaxCode[];
  currency: Currency;
  /** What a new item starts with, from the shop's kind of register. */
  productDefaults: { taxCode: string; serviceCharge: boolean; sendToKitchen: boolean };
  /** Upper-case SKUs more than one active item has (two devices offline can do that). */
  duplicateSkus: string[];
  /** Scale codes more than one active item has (ADR 0039). */
  duplicateScaleCodes: number[];
};

export const menuQuery = queryOptions({
  queryKey: ["menu"],
  queryFn: () => get<MenuData>("/api/admin/menu"),
});

import { MAX_VARIANT_LABEL, type Product } from "@openkedai/db";
import { readStockInput, stockInputText } from "./stock-input";

/**
 * The product form's stock and variant fields (ADR 0040): Track stock, the count asked when it is
 * switched on, the low-stock level in the item's unit, Variant of and its label.
 */
export type StockForm = {
  trackStock: boolean;
  /** "How many do you have now?": asked only when tracking is switched on; empty: no count. */
  countText: string;
  lowText: string;
  parentId: string | null;
  variantLabel: string;
};

export function stockFormOf(product: Product | null): StockForm {
  return {
    trackStock: product?.trackStock ?? false,
    countText: "",
    lowText: product?.lowStock != null ? stockInputText(product.lowStock) : "",
    parentId: product?.parentId ?? null,
    variantLabel: product?.variantLabel ?? "",
  };
}

export type StockFormRead =
  | {
      ok: true;
      fields: {
        trackStock: boolean;
        lowStock: number | null;
        parentId: string | null;
        variantLabel: string | null;
      };
      /** The count to save after the item, when tracking was just switched on. */
      count: number | null;
    }
  | { ok: false; field: "count" | "low" | "label" };

/**
 * Reads the fields in the item's unit. `wasTracking`: the saved item already tracks stock, so no
 * count is asked. A variant needs a label (the choice at the till shows it).
 */
export function readStockForm(
  form: StockForm,
  unit: Product["unit"],
  wasTracking: boolean,
): StockFormRead {
  const low = form.lowText.trim() === "" ? null : readStockInput(form.lowText, unit, "zeroOrMore");
  if (form.lowText.trim() !== "" && low === null) return { ok: false, field: "low" };
  const asksCount = form.trackStock && !wasTracking && form.countText.trim() !== "";
  const count = asksCount ? readStockInput(form.countText, unit, "zeroOrMore") : null;
  if (asksCount && count === null) return { ok: false, field: "count" };
  const label = form.variantLabel.trim();
  if (form.parentId && (label === "" || label.length > MAX_VARIANT_LABEL)) {
    return { ok: false, field: "label" };
  }
  return {
    ok: true,
    fields: {
      trackStock: form.trackStock,
      lowStock: low,
      parentId: form.parentId,
      variantLabel: form.parentId ? label : null,
    },
    count,
  };
}

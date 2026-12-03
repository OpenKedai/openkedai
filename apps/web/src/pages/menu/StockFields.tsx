import type { MeasureUnit } from "@openkedai/core";
import { useQuery } from "@tanstack/react-query";
import { type Currency, parsePrice, priceInput } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { Product } from "../../lib/menu";
import { quantityInput, quantityText, readQuantity } from "../../lib/stock";
import { stockLevelsQuery } from "../../lib/stock-api";
import { Checkbox, Field, TextInput } from "../../ui/controls";

/** The product form's stock and variant fields as typed (ADR 0040). */
export type StockDraft = {
  trackStock: boolean;
  /** Asked when tracking is switched on: becomes a count once the item is saved. */
  countNow: string;
  lowStock: string;
  cost: string;
  parentId: string;
  variantLabel: string;
  /** A parent with variants: its variants are counted, never it (ADR 0040). */
  isParent: boolean;
};

export type StockErrors = Partial<
  Record<"countNow" | "lowStock" | "cost" | "variantLabel", string>
>;

export function stockDraftOf(
  product: Product | undefined,
  currency: Currency,
  isParent = false,
): StockDraft {
  return {
    trackStock: product?.trackStock ?? false,
    countNow: "",
    lowStock: quantityInput(product?.lowStock),
    cost:
      product?.cost === null || product?.cost === undefined
        ? ""
        : priceInput(product.cost, currency),
    parentId: product?.parentId ?? "",
    variantLabel: product?.variantLabel ?? "",
    isParent,
  };
}

/** Whether the form asks how many there are now: tracking switched on just now. */
export const asksCount = (draft: StockDraft, product: Product | undefined) =>
  draft.trackStock && !product?.trackStock && !draft.isParent;

/** Whether the cost shows: for tracked items, or an item that has one. */
export const showsCost = (draft: StockDraft, product: Product | undefined) =>
  draft.trackStock || (product?.cost ?? null) !== null;

/**
 * The draft as the hub takes it, and the count to save after the item; or what's wrong, by
 * field. Quantities are typed in the item's unit and sent in thousandths; the cost in sen.
 */
export function readStockDraft(
  draft: StockDraft,
  product: Product | undefined,
  unit: MeasureUnit | null,
  currency: Currency,
):
  | {
      body: {
        trackStock: boolean;
        lowStock: number | null;
        parentId: string | null;
        variantLabel: string | null;
        cost?: number | null;
      };
      count: number | null;
    }
  | { errors: StockErrors } {
  const errors: StockErrors = {};
  const lowStock =
    draft.lowStock.trim() === "" ? null : readQuantity(draft.lowStock, unit, "zeroOrMore");
  if (lowStock === null && draft.lowStock.trim() !== "")
    errors.lowStock = t("office.product.quantityError");
  const count =
    asksCount(draft, product) && draft.countNow.trim() !== ""
      ? readQuantity(draft.countNow, unit, "zeroOrMore")
      : null;
  if (count === null && asksCount(draft, product) && draft.countNow.trim() !== "")
    errors.countNow = t("office.product.quantityError");
  const cost = draft.cost.trim() === "" ? null : parsePrice(draft.cost, currency);
  if (showsCost(draft, product) && draft.cost.trim() !== "" && (cost === null || cost < 0))
    errors.cost = t("office.product.costError");
  if (draft.parentId && !draft.variantLabel.trim())
    errors.variantLabel = t("office.product.variantLabelNeeded");
  if (Object.keys(errors).length > 0) return { errors };
  return {
    body: {
      trackStock: draft.trackStock,
      lowStock,
      parentId: draft.parentId || null,
      variantLabel: draft.parentId ? draft.variantLabel.trim() : null,
      ...(showsCost(draft, product) && { cost }),
    },
    count,
  };
}

/**
 * Track stock (asking how many there are now when switched on), the low stock level and the
 * cost, per piece or per unit of an item sold by weight or length.
 */
export function StockFields({
  draft,
  product,
  unit,
  currency,
  errors,
  onChange,
}: {
  draft: StockDraft;
  product: Product | undefined;
  unit: MeasureUnit | null;
  currency: Currency;
  errors: StockErrors;
  onChange: (changes: Partial<StockDraft>) => void;
}) {
  const levels = useQuery({ ...stockLevelsQuery, enabled: Boolean(product?.trackStock) });
  const onHand = product
    ? levels.data?.rows.find((row) => row.productId === product.id)?.onHand
    : undefined;
  return (
    <fieldset className="space-y-3 rounded-lg bg-subtle p-3 ring-1 ring-border">
      <legend className="sr-only">{t("office.product.stock")}</legend>
      <div>
        <Checkbox
          label={t("office.product.trackStock")}
          checked={draft.trackStock}
          onChange={(trackStock) => onChange({ trackStock })}
        />
        <p className="pl-7 text-sm text-quiet">
          {product?.trackStock && onHand !== undefined
            ? t("office.product.onHand", { quantity: quantityText(onHand, unit) })
            : t("office.product.trackStockHint")}
        </p>
      </div>
      {draft.trackStock && (
        <div className="grid gap-3 sm:grid-cols-2">
          {asksCount(draft, product) && (
            <Field
              label={unit ? t("office.product.countNowIn", { unit }) : t("office.product.countNow")}
              hint={t("office.product.countNowHint")}
              error={errors.countNow}
            >
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="decimal"
                  autoComplete="off"
                  value={draft.countNow}
                  onChange={(e) => onChange({ countNow: e.target.value })}
                />
              )}
            </Field>
          )}
          <Field
            label={unit ? t("office.product.lowStockIn", { unit }) : t("office.product.lowStock")}
            hint={t("office.product.lowStockHint")}
            error={errors.lowStock}
          >
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                autoComplete="off"
                value={draft.lowStock}
                onChange={(e) => onChange({ lowStock: e.target.value })}
              />
            )}
          </Field>
        </div>
      )}
      {showsCost(draft, product) && (
        <Field
          label={
            unit
              ? t("office.product.costPer", { unit, symbol: currency.symbol })
              : t("office.product.cost", { symbol: currency.symbol })
          }
          hint={t("office.product.costHint")}
          error={errors.cost}
        >
          {(id) => (
            <TextInput
              id={id}
              inputMode="decimal"
              autoComplete="off"
              placeholder="4.50"
              className="sm:max-w-[50%]"
              value={draft.cost}
              onChange={(e) => onChange({ cost: e.target.value })}
            />
          )}
        </Field>
      )}
    </fieldset>
  );
}

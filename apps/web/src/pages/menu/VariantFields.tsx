import { useMutation, useQueryClient } from "@tanstack/react-query";
import { post } from "../../lib/api";
import { t } from "../../lib/i18n";
import { priceText } from "../../lib/measure";
import { type MenuData, menuQuery, type Product } from "../../lib/menu";
import { reorder, variantsOf } from "../../lib/variants";
import { Button, Field, Select, TextInput } from "../../ui/controls";
import { ErrorNotice } from "../../ui/layout";
import type { StockDraft, StockErrors } from "./StockFields";

/** What `POST /api/admin/products` needs to save an item with only its sort order changed. */
function withSortOrder(product: Product, sortOrder: number) {
  return {
    id: product.id,
    categoryId: product.categoryId,
    name: product.name,
    price: product.price,
    taxCode: product.taxCode,
    serviceCharge: product.serviceCharge,
    sendToKitchen: product.sendToKitchen,
    sortOrder,
  };
}

/**
 * Variants (ADR 0040). An item with variants lists them in the till's order, with Up and Down,
 * and Make variants adds more. Any other item can become a variant of an item that isn't one
 * (Variant of, with its label), or get variants of its own once saved.
 */
export function VariantFields({
  data,
  product,
  draft,
  errors,
  onChange,
  onMakeVariants,
}: {
  data: MenuData;
  product: Product | undefined;
  draft: StockDraft;
  errors: StockErrors;
  onChange: (changes: Partial<StockDraft>) => void;
  onMakeVariants?: ((product: Product) => void) | undefined;
}) {
  const groups = variantsOf(data.products);
  const variants = product ? (groups.get(product.id) ?? []) : [];
  const queryClient = useQueryClient();
  const move = useMutation({
    mutationFn: async ({ from, to }: { from: number; to: number }) => {
      for (const { product: each, sortOrder } of reorder(variants, from, to)) {
        await post("/api/admin/products", withSortOrder(each, sortOrder));
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: menuQuery.queryKey }),
  });

  if (product && variants.length > 0) {
    return (
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium text-label">
          {t("office.product.variants")}
        </legend>
        <p className="text-sm text-quiet">{t("office.product.variantsHelp")}</p>
        <ol className="divide-y divide-border-soft rounded-lg bg-subtle ring-1 ring-border">
          {variants.map((variant, index) => (
            <li key={variant.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium text-ink">{variant.variantLabel ?? variant.name}</span>
                {variant.sku && (
                  <span className="ml-2 font-mono text-xs text-quiet">{variant.sku}</span>
                )}
              </span>
              <span className="text-ink-soft tabular-nums">
                {priceText(variant, data.currency)}
              </span>
              <span className="flex">
                <MoveButton
                  label={t("office.product.moveUp", { name: variant.name })}
                  disabled={index === 0 || move.isPending}
                  onClick={() => move.mutate({ from: index, to: index - 1 })}
                  up
                />
                <MoveButton
                  label={t("office.product.moveDown", { name: variant.name })}
                  disabled={index === variants.length - 1 || move.isPending}
                  onClick={() => move.mutate({ from: index, to: index + 1 })}
                />
              </span>
            </li>
          ))}
        </ol>
        <ErrorNotice error={move.error} />
        {onMakeVariants && (
          <Button onClick={() => onMakeVariants(product)}>
            {t("office.product.makeVariants")}
          </Button>
        )}
      </fieldset>
    );
  }

  // Parents: items that aren't variants, not this one, by name.
  const parents = data.products
    .filter((each) => !each.parentId && each.id !== product?.id)
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">{t("office.product.variants")}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("office.product.variantOf")}>
          {(id) => (
            <Select
              id={id}
              value={draft.parentId}
              onChange={(e) => onChange({ parentId: e.target.value })}
            >
              <option value="">{t("office.product.notVariant")}</option>
              {parents.map((parent) => (
                <option key={parent.id} value={parent.id}>
                  {parent.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {draft.parentId && (
          <Field
            label={t("office.product.variantLabel")}
            hint={t("office.product.variantLabelHint")}
            error={errors.variantLabel}
          >
            {(id) => (
              <TextInput
                id={id}
                maxLength={60}
                autoComplete="off"
                value={draft.variantLabel}
                onChange={(e) => onChange({ variantLabel: e.target.value })}
              />
            )}
          </Field>
        )}
      </div>
      {product && !draft.parentId && !product.parentId && onMakeVariants && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => onMakeVariants(product)}>
            {t("office.product.makeVariants")}
          </Button>
          <p className="min-w-0 flex-1 text-sm text-quiet">{t("office.product.variantsHelp")}</p>
        </div>
      )}
    </fieldset>
  );
}

function MoveButton({
  label,
  disabled,
  onClick,
  up = false,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  up?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-9 items-center justify-center rounded-lg text-ink-soft hover:bg-hover-strong disabled:text-faint disabled:hover:bg-transparent"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className={`size-4 ${up ? "" : "rotate-180"}`}>
        <path
          d="M5 12l5-5 5 5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

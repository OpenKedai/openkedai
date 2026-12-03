import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { t } from "../../lib/i18n";
import type { Product } from "../../lib/menu";
import { menuQuery } from "../../lib/menu";
import { Field, TextInput } from "../../ui/controls";

/** After a stock write: the stock pages and the menu (costs, on hand) load again. */
export function useStockSaved(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["stock"] }),
      queryClient.invalidateQueries({ queryKey: menuQuery.queryKey }),
    ]);
  };
}

/** The lines of a receipt or an adjustment: each item's name, its fields, and Remove. */
export function LineList({
  lines,
  onRemove,
  render,
}: {
  lines: readonly Product[];
  onRemove: (index: number) => void;
  render: (product: Product, index: number) => ReactNode;
}) {
  if (lines.length === 0) return null;
  return (
    <ul className="divide-y divide-border-soft rounded-lg bg-subtle ring-1 ring-border">
      {lines.map((product, index) => (
        <li key={product.id} className="space-y-2 p-3">
          <div className="flex items-start justify-between gap-3">
            <p className="min-w-0 text-sm">
              <span className="font-medium text-ink">{product.name}</span>
              {product.sku && (
                <span className="ml-2 font-mono text-xs text-quiet">{product.sku}</span>
              )}
            </p>
            <button
              type="button"
              onClick={() => onRemove(index)}
              className="-my-1 shrink-0 rounded-lg px-2 py-1 text-sm text-danger hover:bg-danger-soft"
              aria-label={t("office.stock.removeLine", { name: product.name })}
            >
              {t("office.remove")}
            </button>
          </div>
          {render(product, index)}
        </li>
      ))}
    </ul>
  );
}

/** A quantity in the item's unit, typed with a point or comma ("12", "0.500"). */
export function QuantityInput({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <TextInput
          id={id}
          inputMode="decimal"
          autoComplete="off"
          autoFocus={autoFocus}
          className="tabular-nums"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

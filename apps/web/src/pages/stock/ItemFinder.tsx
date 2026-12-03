import { useId, useState } from "react";
import { t } from "../../lib/i18n";
import type { Product } from "../../lib/menu";
import { filterProducts } from "../../lib/product-filter";
import { TextInput } from "../../ui/controls";

const MAX_MATCHES = 6;

/**
 * Adds an item to a list of lines: type a name, SKU or barcode and pick a match, or scan a
 * barcode (a scanner types it and presses Enter, which takes the first match).
 */
export function ItemFinder({
  products,
  exclude,
  onPick,
  autoFocus = false,
}: {
  products: readonly Product[];
  exclude: ReadonlySet<string>;
  onPick: (product: Product) => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const id = useId();
  const matches = text.trim()
    ? filterProducts(
        products.filter((product) => !exclude.has(product.id)),
        text,
      ).slice(0, MAX_MATCHES)
    : [];
  const pick = (product: Product) => {
    onPick(product);
    setText("");
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-label">
        {t("office.stock.find")}
      </label>
      <TextInput
        id={id}
        type="search"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={t("office.stock.findPlaceholder")}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (matches[0]) pick(matches[0]);
        }}
      />
      {text.trim() !== "" && (
        <ul className="divide-y divide-border-soft overflow-hidden rounded-lg bg-raised ring-1 ring-border">
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-sm text-quiet">{t("office.stock.findNone")}</li>
          ) : (
            matches.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => pick(product)}
                  className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm text-ink hover:bg-hover-strong"
                >
                  <span className="font-medium">{product.name}</span>
                  {product.sku && (
                    <span className="shrink-0 font-mono text-xs text-quiet">{product.sku}</span>
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

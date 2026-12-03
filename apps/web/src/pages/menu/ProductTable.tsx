import { useQuery } from "@tanstack/react-query";
import { money, percent } from "../../lib/format";
import { useHubFeature } from "../../lib/hub";
import { intlTag, t } from "../../lib/i18n";
import { priceText } from "../../lib/measure";
import type { MenuData, Product } from "../../lib/menu";
import { filterProducts, hasDuplicateScaleCode, hasDuplicateSku } from "../../lib/product-filter";
import { quantityText } from "../../lib/stock";
import { stockLevelsQuery } from "../../lib/stock-api";
import { variantsOf, withVariants } from "../../lib/variants";
import { RowButton } from "../../ui/controls";
import { Cell, Notice, Table } from "../../ui/layout";
import { RowActions } from "./RowActions";

/** Rows drawn at once: thousands of goods would make the page slow to type in. */
const MAX_ROWS = 200;

/**
 * The items, filtered by name, SKU, barcode or scale code, with each SKU and scale code under its
 * name, and the price per unit of items sold by weight or length ("RM12.90/kg").
 */
export function ProductTable({
  data,
  search,
  onEdit,
  onDelete,
}: {
  data: MenuData;
  search: string;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
}) {
  const categories = new Map(data.categories.map((category) => [category.id, category.name]));
  const rates = new Map(data.taxCodes.map((code) => [code.code, code.rateBasisPoints]));
  const duplicates = new Set(data.duplicateSkus);
  const sharedScaleCodes = new Set(data.duplicateScaleCodes ?? []);
  const found = filterProducts(data.products, search);
  // Variants sit right under their parent (ADR 0040).
  const rows = withVariants(found, data.products);
  const shown = rows.slice(0, MAX_ROWS);
  const groups = variantsOf(data.products);
  const stockOn = useHubFeature("stock");
  const levels = useQuery({ ...stockLevelsQuery, enabled: stockOn });
  const onHand = new Map(levels.data?.rows.map((row) => [row.productId, row]) ?? []);
  return (
    <>
      {data.duplicateSkus.length > 0 && (
        <div className="mb-3">
          <Notice tone="error">
            {t("office.menu.duplicateSkus", { skus: data.duplicateSkus.join(", ") })}
          </Notice>
        </div>
      )}
      {sharedScaleCodes.size > 0 && (
        <div className="mb-3">
          <Notice tone="error">
            {t("office.menu.sharedScaleCodes", { codes: [...sharedScaleCodes].join(", ") })}
          </Notice>
        </div>
      )}
      {shown.length === 0 ? (
        <p className="text-sm text-quiet">{t("office.menu.empty")}</p>
      ) : (
        <Table
          head={[
            t("office.menu.name"),
            { label: t("office.menu.category"), wide: true },
            { label: t("office.menu.price"), numeric: true },
            ...(stockOn ? [{ label: t("office.menu.onHand"), numeric: true, wide: true }] : []),
            { label: t("office.menu.taxCode"), wide: true },
            { label: "", wide: true },
          ]}
        >
          {shown.map(({ product, variant }) => {
            const variants = groups.get(product.id)?.length ?? 0;
            const level = onHand.get(product.id);
            const duplicate = hasDuplicateSku(product.sku, duplicates);
            const sharedScale = hasDuplicateScaleCode(product.scaleCode, sharedScaleCodes);
            return (
              <tr key={product.id} data-variant={variant || undefined}>
                <Cell className={variant ? "pl-8 sm:pl-8" : ""}>
                  <RowButton onClick={() => onEdit(product)}>{product.name}</RowButton>
                  {variant && product.variantLabel && (
                    <span className="ml-2 inline-block rounded bg-chip px-1.5 py-0.5 text-xs text-ink-soft">
                      {product.variantLabel}
                    </span>
                  )}
                  {variants > 0 && (
                    <span className="ml-2 inline-block rounded-full bg-primary-tint px-2 py-0.5 text-xs font-medium text-primary-strong">
                      {t("office.menu.variantsCount", { count: variants })}
                    </span>
                  )}
                  {(product.sku || product.scaleCode) && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-quiet">
                      {product.sku && <span className="font-mono">{product.sku}</span>}
                      {duplicate && <Flag>{t("office.menu.duplicateSku")}</Flag>}
                      {product.scaleCode && (
                        <span className="tabular-nums">
                          {t("office.menu.scaleCodeShort", { code: product.scaleCode })}
                        </span>
                      )}
                      {sharedScale && <Flag>{t("office.menu.sharedScaleCode")}</Flag>}
                    </span>
                  )}
                  {/* Phones have no On hand column: it goes under the name. */}
                  {stockOn && product.trackStock && level && (
                    <span className="mt-0.5 block text-xs text-quiet tabular-nums sm:hidden">
                      {t("office.product.onHand", {
                        quantity: quantityText(level.onHand, product.unit),
                      })}
                    </span>
                  )}
                </Cell>
                <Cell wide className="text-muted">
                  {(product.categoryId && categories.get(product.categoryId)) ||
                    t("office.menu.noCategory")}
                </Cell>
                <Cell numeric>
                  {product.openPrice ? (
                    <span className="text-muted">
                      {t("office.menu.openPrice")}
                      {product.price > 0 && (
                        <span className="block text-xs">{money(product.price, data.currency)}</span>
                      )}
                    </span>
                  ) : (
                    <span className="whitespace-nowrap">{priceText(product, data.currency)}</span>
                  )}
                </Cell>
                {stockOn && (
                  <Cell numeric wide className="whitespace-nowrap">
                    {product.trackStock && level ? (
                      <span
                        className={
                          level.onHand < 0 || level.state === "out"
                            ? "text-danger"
                            : level.state === "low"
                              ? "text-warn"
                              : "text-ink"
                        }
                      >
                        {quantityText(level.onHand, product.unit)}
                      </span>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </Cell>
                )}
                <Cell wide>
                  {product.taxCode}{" "}
                  <span className="text-quiet">{percent(rates.get(product.taxCode) ?? 0)}</span>
                </Cell>
                <RowActions onEdit={() => onEdit(product)} onDelete={() => onDelete(product)} />
              </tr>
            );
          })}
        </Table>
      )}
      {rows.length > shown.length && (
        <p className="mt-3 text-sm text-quiet">
          {t("office.menu.showingFirst", {
            shown: shown.length.toLocaleString(intlTag()),
            total: rows.length.toLocaleString(intlTag()),
          })}
        </p>
      )}
    </>
  );
}

/** A red chip beside a code another item has too. */
function Flag({ children }: { children: string }) {
  return (
    <span className="rounded-full bg-danger-soft px-2 py-0.5 font-medium text-danger-ink ring-1 ring-danger-line">
      {children}
    </span>
  );
}

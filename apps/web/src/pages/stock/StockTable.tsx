import { type Currency, money } from "../../lib/format";
import { intlTag, t } from "../../lib/i18n";
import { quantityText, type StockRowView, stockName } from "../../lib/stock";
import { RowButton } from "../../ui/controls";
import { Cell, Table } from "../../ui/layout";

/** Rows drawn at once: the search finds the others. */
const MAX_ROWS = 300;

/** Below zero, out or low, as a chip; nothing when stock is fine. */
export function StateChip({ row }: { row: Pick<StockRowView, "onHand" | "state"> }) {
  if (row.state === "ok") return null;
  const negative = row.onHand < 0;
  const label = negative
    ? t("office.stock.state.negative")
    : t(row.state === "out" ? "office.stock.state.out" : "office.stock.state.low");
  const tone =
    row.state === "out"
      ? "bg-danger-soft text-danger-ink ring-danger-line"
      : "bg-warn-tint text-warn-deep ring-border";
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ${tone}`}
    >
      {label}
    </span>
  );
}

/**
 * The tracked items: on hand in each item's unit ("24", "12.345 kg", "−2" in red), the low level,
 * cost and value; variants under their parent's name with their label.
 */
export function StockTable({
  rows,
  currency,
  onOpen,
}: {
  rows: readonly StockRowView[];
  currency: Currency;
  onOpen: (row: StockRowView) => void;
}) {
  const shown = rows.slice(0, MAX_ROWS);
  return (
    <>
      <Table
        head={[
          t("office.stock.item"),
          { label: t("office.stock.onHand"), numeric: true },
          { label: t("office.stock.lowAt"), numeric: true, wide: true },
          { label: t("office.stock.cost"), numeric: true, wide: true },
          { label: t("office.stock.value"), numeric: true },
        ]}
      >
        {shown.map((row) => {
          const { name, variant } = stockName(row);
          return (
            <tr key={row.productId} data-testid="stock-row">
              <Cell>
                <RowButton onClick={() => onOpen(row)}>{name}</RowButton>
                {variant && (
                  <span className="ml-2 inline-block rounded bg-chip px-1.5 py-0.5 text-xs text-ink-soft">
                    {variant}
                  </span>
                )}
                {row.sku && (
                  <span className="mt-0.5 block font-mono text-xs text-quiet">{row.sku}</span>
                )}
              </Cell>
              <Cell numeric className="whitespace-nowrap">
                <span
                  className={`font-medium ${row.onHand < 0 ? "text-danger" : "text-ink"}`}
                  data-testid="on-hand"
                >
                  {quantityText(row.onHand, row.unit)}
                </span>
                <span className="mt-0.5 block">
                  <StateChip row={row} />
                </span>
              </Cell>
              <Cell numeric wide className="whitespace-nowrap text-muted">
                {row.lowStock === null ? "—" : quantityText(row.lowStock, row.unit)}
              </Cell>
              <Cell numeric wide className="whitespace-nowrap">
                {row.cost === null ? (
                  <span className="text-faint">—</span>
                ) : (
                  <>
                    {money(row.cost, currency)}
                    {row.unit && (
                      <span className="block text-xs text-quiet">
                        {t("office.stock.perUnit", { unit: row.unit })}
                      </span>
                    )}
                  </>
                )}
              </Cell>
              <Cell numeric className="whitespace-nowrap">
                {row.value === null ? (
                  <span className="text-faint">—</span>
                ) : (
                  money(row.value, currency)
                )}
              </Cell>
            </tr>
          );
        })}
      </Table>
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

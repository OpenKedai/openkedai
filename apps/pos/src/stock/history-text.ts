import { formatStock, isStockReason, type MeasureUnit, type StockRow } from "@openkedai/core";
import type { Translate } from "@openkedai/i18n";

/** Words for a stock movement (ADR 0040), as the back office's history writes them. */

const SOURCES = ["device", "product", "office", "csv", "import"] as const;
type Source = (typeof SOURCES)[number];
const isSource = (value: string | undefined): value is Source => SOURCES.includes(value as Source);

/** "Received", "Damaged" for an adjustment (an unknown reason code as written), "Sold"… */
export function historyKind(t: Translate, row: StockRow): string {
  if (row.kind === "adjusted" && row.reason) {
    return isStockReason(row.reason) ? t(`stock.reason.${row.reason}`) : row.reason;
  }
  return t(`stock.kind.${row.kind}`);
}

/** "+12", "−2", "0.346 kg": the change to on hand; a written-off refund changes nothing. */
export function historyChange(row: StockRow, unit: MeasureUnit | null): string {
  const text = formatStock(row.delta, unit);
  return row.delta > 0 ? `+${text}` : text;
}

/** The movement's details: counted against expected, supplier, reference or receipt, note. */
export function historyDetails(t: Translate, row: StockRow, unit: MeasureUnit | null): string[] {
  const details: string[] = [];
  if (row.kind === "counted") {
    details.push(
      t("stock.history.countedOf", {
        counted: formatStock(row.quantity, unit),
        expected: formatStock(row.expected ?? 0, unit),
      }),
    );
    if (isSource(row.reason)) details.push(t(`stock.source.${row.reason}`));
  }
  if (row.kind === "adjusted") details.push(t("stock.kind.adjusted"));
  if (row.kind === "written_off") {
    details.push(t("stock.history.writtenOff", { quantity: formatStock(row.quantity, unit) }));
  }
  if ((row.kind === "refund" || row.kind === "written_off") && row.reason) details.push(row.reason);
  if (row.supplier) details.push(t("stock.history.supplier", { supplier: row.supplier }));
  if (row.reference) {
    details.push(
      row.kind === "received"
        ? t("stock.history.reference", { reference: row.reference })
        : t("stock.history.receipt", { reference: row.reference }),
    );
  }
  if (row.note) details.push(row.note);
  return details;
}

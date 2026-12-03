import type { Translate } from "@openkedai/i18n";
import { ClockInRequiredError } from "../pos/attendance";
import { StockInputError, StockNotAllowedError } from "../pos/stock";

/** What went wrong with a stock write, in words. */
export function stockErrorMessage(
  t: Translate,
  caught: unknown,
  nameOf: (productId: string) => string,
): string {
  if (caught instanceof StockNotAllowedError) return t("stock.error.notAllowed");
  if (caught instanceof ClockInRequiredError) return t("attendance.required");
  if (caught instanceof StockInputError) {
    const name = caught.productId ? nameOf(caught.productId) : "";
    if (caught.problem === "untracked") return t("stock.untracked", { name });
    if (caught.problem === "note") return t("stock.adjust.noteRequired");
    if (caught.problem === "empty") return t("stock.error.noLines");
    if (caught.problem === "quantity") return t("stock.error.quantity");
  }
  return t("common.error", { message: caught instanceof Error ? caught.message : String(caught) });
}

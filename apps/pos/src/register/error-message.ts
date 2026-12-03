import type { Translate } from "@openkedai/i18n";
import { ClockInRequiredError } from "../pos/attendance";
import { PriceEntryNotAllowedError, PriceRequiredError } from "../pos/price-entry";

/** What the register's error bar says about something that went wrong, in words. */
export function registerErrorMessage(t: Translate, caught: unknown): string {
  if (caught instanceof ClockInRequiredError) return t("attendance.required");
  if (caught instanceof PriceEntryNotAllowedError) return t("register.priceNotAllowed");
  if (caught instanceof PriceRequiredError) return t("register.priceRequired");
  return t("common.error", { message: caught instanceof Error ? caught.message : String(caught) });
}

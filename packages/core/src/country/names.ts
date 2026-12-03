import type { TaxCode } from "./types";

/**
 * A tax code's name for a screen in `locale` (`en`, `ms`, `zh-Hans`): the pack's translation when
 * it has one, else its own `name`. Names are country data, kept in the pack (ADR 0006).
 */
export function taxCodeName(code: Pick<TaxCode, "name" | "names">, locale: string): string {
  return code.names?.[locale] ?? code.name;
}

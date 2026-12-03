/**
 * Quantity entry at the till (the plan of 2026-12-02): "3*" typed before a scan, a tap or a code.
 * Quantities are read here and only here, so decimal quantities with a unit (M15b) change one
 * place.
 */

/** The most one entry may add. */
export const MAX_ENTERED_QUANTITY = 999;

/**
 * "3*", "3 *", "3×", with an optional rest ("3*milo", "3*0400100000014"). Not a prefix when
 * the whole text is an exact code or SKU (the caller checks that first). M15b room: "0.5*"
 * returns `{ kind: "decimal" }`, refused today.
 */
export type QuantityPrefix =
  | { kind: "quantity"; quantity: number; rest: string }
  | { kind: "decimal"; text: string; rest: string }
  | { kind: "tooMany"; rest: string }
  | null;

/** Only `*` and `×` mark a quantity: `3x` is too often a SKU like `3X`. */
const PREFIX = /^\s*(\d+(?:[.,]\d+)?)\s*[*×]\s*([\s\S]*)$/;

export function readQuantityPrefix(text: string): QuantityPrefix {
  const match = PREFIX.exec(text);
  if (!match) return null;
  const number = match[1] ?? "";
  const rest = (match[2] ?? "").trim();
  if (!/^\d+$/.test(number)) return { kind: "decimal", text: number, rest };
  const quantity = Number(number);
  if (quantity < 1) return null;
  if (quantity > MAX_ENTERED_QUANTITY) return { kind: "tooMany", rest };
  return { kind: "quantity", quantity, rest };
}

/**
 * A quantity typed on the Qty pad: a whole number from 1 to 999, or why not. The pad has no
 * decimal key today; M15b adds one with a unit.
 */
export function readPadQuantity(
  text: string,
): { ok: true; quantity: number } | { ok: false; reason: "whole" | "tooMany" } {
  if (!/^\d+$/.test(text.trim())) return { ok: false, reason: "whole" };
  const quantity = Number(text.trim());
  if (quantity < 1) return { ok: false, reason: "whole" };
  if (quantity > MAX_ENTERED_QUANTITY) return { ok: false, reason: "tooMany" };
  return { ok: true, quantity };
}

/** What the next scan or tap adds, and the text left in the search to look for. */
export type EntryQuantity =
  | { kind: "none"; search: string }
  | { kind: "quantity"; quantity: number; search: string }
  /** "0.5*" or "1000*": refused, said in words; the scan or tap adds nothing. */
  | { kind: "refused"; reason: "whole" | "tooMany"; search: string };

/**
 * The quantity a scan or a tap takes: the Qty pad's when one was set, else a "3*" typed at the
 * start of the search (the caller first checks that the whole search isn't an exact code). The
 * search looks for what follows the prefix, so "3*milo" lists Milo and a tap adds three.
 */
export function entryQuantity(query: string, pad: number | null): EntryQuantity {
  const prefix = readQuantityPrefix(query);
  const search = prefix ? prefix.rest : query;
  if (pad !== null) return { kind: "quantity", quantity: pad, search };
  if (!prefix) return { kind: "none", search };
  if (prefix.kind === "quantity") return { kind: "quantity", quantity: prefix.quantity, search };
  return { kind: "refused", reason: prefix.kind === "tooMany" ? "tooMany" : "whole", search };
}

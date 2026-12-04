/**
 * The narrowest product column, in points, that fits the register's search with its tools (Qty,
 * Check price, Custom amount) beside it and still shows what is typed. Narrower, the tools go on
 * their own row under the search, as on a phone.
 */
export const SEARCH_TOOLS_BESIDE_MIN_WIDTH = 600;

/**
 * Whether the search's tools sit beside it: only on a wide screen (`wideWindow`) whose product
 * column is wide enough. A tablet in portrait is a wide window, but the order beside the products
 * leaves their column narrow. `columnWidth` is 0 until the column has been measured.
 */
export function searchToolsBeside(wideWindow: boolean, columnWidth: number): boolean {
  if (!wideWindow) return false;
  return columnWidth === 0 || columnWidth >= SEARCH_TOOLS_BESIDE_MIN_WIDTH;
}

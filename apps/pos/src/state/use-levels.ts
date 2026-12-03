import type { Product } from "@openkedai/db";
import { useEffect, useMemo, useState } from "react";
import { onHandOf } from "../pos/stock";
import { usePos } from "./pos-context";

/**
 * On hand for the tracked products among `products` (ADR 0040), read again each time the stock
 * projection catches up. Null while the till shows no stock, so nothing about stock is drawn;
 * an empty map when nothing is tracked (no query is made).
 */
export function useLevels(products: readonly Product[] | null): ReadonlyMap<string, number> | null {
  const { status, stock } = usePos();
  const ctx = status.kind === "ready" ? status.ctx : null;
  const ids = useMemo(
    () => (products ?? []).filter((product) => product.trackStock).map((product) => product.id),
    [products],
  );
  const key = ids.join(",");
  const [levels, setLevels] = useState<ReadonlyMap<string, number>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `ids`; version reloads
  useEffect(() => {
    if (!ctx || !stock.shown || ids.length === 0) {
      setLevels(new Map());
      return;
    }
    let current = true;
    void onHandOf(ctx, ids).then((found) => {
      if (current) setLevels(found);
    });
    return () => {
      current = false;
    };
  }, [ctx, stock.shown, stock.version, key]);
  return stock.shown ? levels : null;
}

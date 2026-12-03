import type { Order } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { useCallback, useRef, useState } from "react";
import type { PosContext } from "../pos/context";
import { addedProductId, stockWarningFor } from "../pos/stock-warning";
import { haptic } from "../ui/haptics";

/** The register's out-of-stock notice (ADR 0040): shown after the add, never stopping it. */
export type StockNotice = { product: Product; onHand: number };

export function useStockWarning(ctx: PosContext, products: readonly Product[], shown: boolean) {
  const [notice, setNotice] = useState<StockNotice | null>(null);
  const latest = useRef({ products, shown });
  latest.current = { products, shown };
  const asked = useRef(0);

  /** After an add: the product it added, checked against its level. Off the sale's path. */
  const check = useCallback(
    (before: Order | null, after: Order) => {
      const ask = ++asked.current;
      const productId = addedProductId(before, after);
      const product = latest.current.products.find((entry) => entry.id === productId);
      if (!product || !latest.current.shown || !product.trackStock) return setNotice(null);
      void stockWarningFor(ctx, after, product, true)
        .then((warning) => {
          if (ask !== asked.current) return;
          if (warning) haptic.warning();
          setNotice(warning ? { product, onHand: warning.onHand } : null);
        })
        .catch(() => undefined);
    },
    [ctx],
  );

  return { notice, check, clear: () => setNotice(null) };
}

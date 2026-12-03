import type { ScaleLabel } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import type { PosContext } from "../pos/context";
import { type PriceCheck, priceCheck } from "../pos/price-check";
import type { Opening } from "../pos/retail-orders";

/** The item the price check card shows, and the scale label it was scanned from, if any. */
export type Checked = PriceCheck & { label: ScaleLabel | null };

/**
 * The register's price check (the till plan's Part B): while on, scans and taps show an item's
 * card instead of adding it. Any role may check; it opens no order and writes nothing. Off when
 * the register loses focus.
 */
export function usePriceCheck(ctx: PosContext, opening: Opening, stockShown = false) {
  const [on, setOn] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const openingRef = useRef({ opening, stockShown });
  openingRef.current = { opening, stockShown };
  // The newest scan wins: an older lookup that finishes later doesn't replace its card.
  const asked = useRef(0);

  const show = useCallback(
    async (product: Product, label: ScaleLabel | null) => {
      const ask = ++asked.current;
      const { opening: now, stockShown: stock } = openingRef.current;
      const found = await priceCheck(ctx, product, now, { stock });
      if (ask === asked.current) setChecked({ ...found, label });
    },
    [ctx],
  );

  const stop = useCallback(() => {
    asked.current += 1;
    setOn(false);
    setChecked(null);
  }, []);

  useFocusEffect(useCallback(() => stop, [stop]));

  return {
    on,
    checked,
    start: () => setOn(true),
    stop,
    show,
    /** Closes the card; the mode stays on for the next item. */
    dismiss: () => setChecked(null),
  };
}

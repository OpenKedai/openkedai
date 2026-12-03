import { useEffect, useMemo, useState } from "react";
import type { PosContext } from "../pos/context";
import type { HubConnection } from "../pos/hub";
import { stockShown } from "../pos/stock";
import type { DeviceStockStatus } from "../pos/stock-projection";

/** What the screens know about stock (ADR 0040). */
export type StockInfo = {
  /** Whether this till shows stock at all (`stockShown`: alone, or a hub with the feature). */
  shown: boolean;
  /** The projection's state, for Settings → Hub and the stock screens. */
  status: DeviceStockStatus;
  /** Goes up each time the projection catches up, so screens showing levels reload. */
  version: number;
};

const IDLE: DeviceStockStatus = { rebuilding: false, processed: 0, behind: false, doneAt: null };

/**
 * Follows the device's stock projection, and starts its first catch-up after the app opens
 * (in the background: on a long log the first pass takes a while, and selling goes on).
 */
export function useStock(ctx: PosContext | null, hub: HubConnection | null): StockInfo {
  const [status, setStatus] = useState<DeviceStockStatus>(IDLE);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!ctx) return;
    setStatus(ctx.stock.status());
    let last = ctx.stock.status();
    let at = 0;
    const unsubscribe = ctx.stock.subscribe((next) => {
      // Progress alone redraws at most once a second: the whole app reads this value.
      const flags = next.behind !== last.behind || next.rebuilding !== last.rebuilding;
      if (!flags && next.error === last.error && Date.now() - at < 1000) return;
      if (last.behind && !next.behind) setVersion((value) => value + 1);
      last = next;
      at = Date.now();
      setStatus(next);
    });
    ctx.stock.kick();
    return unsubscribe;
  }, [ctx]);
  const shown = stockShown(hub);
  return useMemo(() => ({ shown, status, version }), [shown, status, version]);
}

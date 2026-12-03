import type { DisplayOrder } from "@openkedai/sync";
import { OrderLines } from "./OrderLines";
import { Totals } from "./Totals";

/**
 * The order as it is rung up. Landscape: lines on the left two thirds, the bill on the right;
 * portrait (a phone held upright, a tablet on its side): lines above, the bill below. Only the
 * lines scroll, so the total never leaves the screen, however long the order.
 */
export function OrderScreen({ order }: { order: DisplayOrder }) {
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] landscape:grid-cols-[minmax(0,1.9fr)_minmax(18rem,1fr)] landscape:grid-rows-1">
      <OrderLines lines={order.lines} moreLines={order.moreLines} className="pt-3" />
      <Totals order={order} />
    </div>
  );
}

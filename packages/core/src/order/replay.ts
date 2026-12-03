import type { OrderEvent } from "../events";
import { compareIds, mergeByDevice, uniqueById } from "../events/merge";
import { applyEvent } from "./reducer";
import type { Order } from "./types";

/**
 * Rebuilds an order from its events, given in any order and with duplicates.
 * Every device and the hub get the same state from the same set of events:
 *
 * 1. Repeated ids are dropped.
 * 2. The opening event is applied first.
 * 3. The rest follow `mergeByDevice`: each device's own order, devices interleaved by id.
 */
export function replayOrder(events: readonly OrderEvent[]): Order | null {
  const unique = uniqueById(events);
  const opening = unique.filter(isOpening).sort((a, b) => compareIds(a.id, b.id));
  const rest = mergeByDevice(unique.filter((event) => !isOpening(event)));
  return [...opening, ...rest].reduce<Order | null>(applyEvent, null);
}

function isOpening(event: OrderEvent): boolean {
  return event.type === "order.opened";
}

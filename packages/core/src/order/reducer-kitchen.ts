import type { OrderEventType } from "../events";
import type { Handler } from "./reducer-tables";
import type { Order, OrderLine } from "./types";

type KitchenEventType = "order.kitchen_bumped" | "order.kitchen_recalled";

/** Events a kitchen display writes; they apply whatever the order's status (ADR 0026). */
export const KITCHEN_EVENTS: readonly OrderEventType[] = [
  "order.kitchen_bumped",
  "order.kitchen_recalled",
];

/** Kitchen display bumps and recalls (ADR 0026), per station and line. */
export const kitchenHandlers: { [T in KitchenEventType]: Handler<T> } = {
  "order.kitchen_bumped": (order, { stationId, lineIds }, stamp) =>
    // The first bump stands when two screens of one station bump the same line.
    updateBumps(order, lineIds, (bumped) => ({ [stationId]: stamp, ...bumped })),

  "order.kitchen_recalled": (order, { stationId, lineIds }) =>
    updateBumps(order, lineIds, ({ [stationId]: _, ...rest } = {}) => rest),
};

function updateBumps(
  order: Order,
  lineIds: readonly string[],
  update: (bumped: OrderLine["bumped"]) => NonNullable<OrderLine["bumped"]>,
): Order | string {
  const missing = lineIds.find((lineId) => !order.lines.some((line) => line.lineId === lineId));
  if (missing) return `Line ${missing} does not exist`;
  return {
    ...order,
    lines: order.lines.map((line) => {
      if (!lineIds.includes(line.lineId)) return line;
      const { bumped: current, ...rest } = line;
      const bumped = update(current);
      return Object.keys(bumped).length > 0 ? { ...rest, bumped } : rest;
    }),
  };
}

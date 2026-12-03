import type { OrderItemAdded } from "../events";
import { MAX_MEASURED_QUANTITY } from "../quantity";
import type { OrderLine } from "./types";

/** Why a measured line was refused (ADR 0039): the schema can't check it for moved lines. */
export const OVER_CAP = "A measured quantity is at most 1,000,000 thousandths";

/** Whether a line sold by weight or length is over the most one line may hold. */
export function overCap(line: Pick<OrderItemAdded, "unit" | "quantity">): boolean {
  return line.unit !== undefined && line.quantity > MAX_MEASURED_QUANTITY;
}

/**
 * The measure fields an added or moved line carries onto the order (ADR 0039). `unit` changes
 * money: a line that arrives without it totals its thousandths as pieces.
 */
export function measureOf(
  item: Pick<OrderItemAdded, "unit" | "tare" | "scaleLabel">,
): Pick<OrderLine, "unit" | "tare" | "scaleLabel"> {
  return {
    ...(item.unit !== undefined && { unit: item.unit }),
    ...(item.tare !== undefined && { tare: item.tare }),
    ...(item.scaleLabel !== undefined && { scaleLabel: item.scaleLabel }),
  };
}

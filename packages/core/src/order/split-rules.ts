import type { OrderSplit } from "../events";
import { orderBill } from "./bill";
import { billableLines } from "./lines";
import type { Order } from "./types";

/** At most this many parts, so a split always fits on screen. */
export const MAX_SPLIT_PARTS = 20;

/**
 * Why `split` can't apply to `order` as it is now, or `undefined` when it can (ADR 0025).
 * The reducer records the reason as a conflict; the POS checks before recording.
 */
export function splitProblem(order: Order, split: OrderSplit): string | undefined {
  const { parts } = split;
  if (parts.length < 2 || parts.length > MAX_SPLIT_PARTS) {
    return `A split has 2 to ${MAX_SPLIT_PARTS} parts`;
  }
  if (new Set(parts.map((part) => part.partId)).size !== parts.length) {
    return "Each part needs its own id";
  }
  const total = orderBill(order).total;
  if (total <= 0) return "There is nothing to split";

  if (split.by === "amount") {
    let fixed = 0;
    for (const part of split.parts.slice(0, -1)) {
      if (part.amount === undefined || part.amount <= 0) {
        return "Every part but the last needs an amount";
      }
      fixed += part.amount;
    }
    if (fixed >= total) return "The amounts must leave something for the last part";
    return undefined;
  }
  if (split.by === "equal") return undefined;

  const lines = new Map(billableLines(order).map((line) => [line.lineId, line]));
  const shares = new Map<string, { of: number; units: number }>();
  for (const part of split.parts) {
    if (part.lines.length === 0) return "Every part needs at least one item";
    for (const entry of part.lines) {
      if (!lines.has(entry.lineId)) return `Line ${entry.lineId} isn't on the bill`;
      if (!isWhole(entry.units) || !isWhole(entry.of) || entry.units > entry.of) {
        return `Line ${entry.lineId} has a share that isn't a whole part of it`;
      }
      const share = shares.get(entry.lineId) ?? { of: entry.of, units: 0 };
      if (share.of !== entry.of) return `Line ${entry.lineId} is shared in different ways`;
      shares.set(entry.lineId, { of: share.of, units: share.units + entry.units });
    }
  }
  for (const lineId of lines.keys()) {
    const share = shares.get(lineId);
    if (!share || share.units !== share.of) return `Line ${lineId} isn't fully in the split`;
  }
  return undefined;
}

function isWhole(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

import type { ScaleRule } from "@openkedai/core";
import {
  clearTake,
  getLocalSetting,
  newId,
  type Product,
  removeTakeLine,
  saveTakeLine,
  setLocalSetting,
  takeLines,
} from "@openkedai/db";
import { isoWithOffset } from "@openkedai/events";
import { SYNC_KEYS } from "@openkedai/sync";
import { type PosContext, scopeOf } from "./context";
import { hubConnection } from "./hub";
import { lookupCode, type ProductIndex } from "./search";
import { mayManageStock, onHandOf, StockNotAllowedError, writeCounts } from "./stock";

/**
 * A stock take on the device (ADR 0040): a draft kept on this device only (`stock_take_lines`),
 * filled by scanning or searching, each count capturing what the projection expected at that
 * moment, so a sale made while the take goes on is counted once. Finishing writes it as
 * `stock.counted` events; products not counted keep their level.
 */

export type StockTake = { takeId: string; startedAt: string; startedBy: string };
export type StockTakeLine = {
  product: Product;
  counted: number;
  expected: number;
  difference: number;
  countedAt: string;
};

/** Local setting holding the take in progress, as JSON; empty when there is none. */
export const STOCK_TAKE_KEY = "stock.take";

/** The longest a "last synced" may be before the take warns about unsynced sales. */
export const SYNC_WARNING_MS = 10 * 60_000;

export async function currentStockTake(ctx: PosContext): Promise<StockTake | null> {
  const saved = await getLocalSetting(ctx.db, STOCK_TAKE_KEY);
  if (!saved) return null;
  try {
    const take = JSON.parse(saved) as StockTake;
    return typeof take.takeId === "string" ? take : null;
  } catch {
    return null;
  }
}

/** The take in progress, or a new one. Only staff the outlet's `stockRole` allows. */
export async function startStockTake(ctx: PosContext, staffId: string): Promise<StockTake> {
  if (!(await mayManageStock(ctx, staffId))) throw new StockNotAllowedError();
  const current = await currentStockTake(ctx);
  if (current) return current;
  const take = { takeId: newId(), startedAt: isoWithOffset(ctx.now()), startedBy: staffId };
  await setLocalSetting(ctx.db, STOCK_TAKE_KEY, JSON.stringify(take));
  return take;
}

/** Sets a product's count; `expected` is what this device's projection says now. */
export async function countProduct(
  ctx: PosContext,
  staffId: string,
  product: Product,
  counted: number,
): Promise<StockTakeLine> {
  if (!Number.isSafeInteger(counted) || counted < 0) throw new RangeError("A count is 0 or more");
  const take = await startStockTake(ctx, staffId);
  await ctx.stock.catchUp();
  const expected = (await onHandOf(ctx, [product.id])).get(product.id) ?? 0;
  const countedAt = isoWithOffset(ctx.now());
  await saveTakeLine(ctx.db, scopeOf(ctx), {
    takeId: take.takeId,
    productId: product.id,
    counted,
    expected,
    countedAt,
    staffId,
  });
  return { product, counted, expected, difference: counted - expected, countedAt };
}

export type CountScan =
  | { kind: "counted"; line: StockTakeLine }
  /** Sold by weight, a price label, or a weight label on an item sold by the piece: type it. */
  | { kind: "askCount"; product: Product }
  /** A parent with variants: choose which variant was counted. */
  | { kind: "chooseVariant"; product: Product }
  /** The item doesn't track stock: say so (a take never switches tracking on). */
  | { kind: "untracked"; product: Product }
  | { kind: "unknown" | "invalid" | "scaleUnknown"; code: string };

/**
 * A scan while counting: one more piece of its item, or a weight label's weight added to the
 * item's count. Items sold by weight without a weight label, and price labels, ask for the count.
 */
export async function countScan(
  ctx: PosContext,
  staffId: string,
  input: { index: ProductIndex; code: string; rules: readonly ScaleRule[] },
): Promise<CountScan> {
  const found = lookupCode(input.index, input.code, input.rules);
  switch (found.kind) {
    case "unknown":
      return { kind: "unknown", code: found.code };
    case "invalid":
      return { kind: "invalid", code: input.code.trim() };
    case "scaleUnknown":
      return { kind: "scaleUnknown", code: found.code };
    case "scaleMismatch":
      return { kind: "askCount", product: found.product };
    default:
      break;
  }
  const { product } = found;
  if (input.index.variants.has(product.id)) return { kind: "chooseVariant", product };
  if (!product.trackStock) return { kind: "untracked", product };
  let add: number;
  if (found.kind === "scale") {
    if (found.label.embedded !== "weight") return { kind: "askCount", product };
    add = found.label.quantity;
  } else {
    if (product.unit) return { kind: "askCount", product };
    add = 1000;
  }
  const already = await countedSoFar(ctx, product.id);
  return { kind: "counted", line: await countProduct(ctx, staffId, product, already + add) };
}

async function countedSoFar(ctx: PosContext, productId: string): Promise<number> {
  const take = await currentStockTake(ctx);
  if (!take) return 0;
  const lines = await takeLines(ctx.db, take.takeId);
  return lines.find((line) => line.productId === productId)?.counted ?? 0;
}

/** The take's lines, newest count first, for the products still in the catalog. */
export async function stockTakeLines(
  ctx: PosContext,
  products: readonly Product[],
): Promise<StockTakeLine[]> {
  const take = await currentStockTake(ctx);
  if (!take) return [];
  const byId = new Map(products.map((product) => [product.id, product]));
  const rows = await takeLines(ctx.db, take.takeId);
  return rows
    .flatMap((row) => {
      const product = byId.get(row.productId);
      return product
        ? [
            {
              product,
              counted: row.counted,
              expected: row.expected,
              difference: row.counted - row.expected,
              countedAt: row.countedAt,
            },
          ]
        : [];
    })
    .reverse();
}

export async function removeCount(ctx: PosContext, productId: string): Promise<void> {
  const take = await currentStockTake(ctx);
  if (take) await removeTakeLine(ctx.db, take.takeId, productId);
}

/**
 * Saves the take as `stock.counted` events (source `device`), each line with the `expected` it
 * captured when counted, then clears the draft. Products archived since are left out.
 */
export async function finishStockTake(
  ctx: PosContext,
  staffId: string,
  products: readonly Product[],
  note?: string,
): Promise<{ lines: number }> {
  const take = await currentStockTake(ctx);
  if (!take) return { lines: 0 };
  const lines = await stockTakeLines(ctx, products);
  if (lines.length > 0) {
    await writeCounts(ctx, staffId, {
      takeId: take.takeId,
      lines: lines
        .slice()
        .reverse()
        .map(({ product, counted, expected }) => ({ productId: product.id, counted, expected })),
      source: "device",
      ...(note !== undefined && { note }),
    });
  }
  await discardStockTake(ctx);
  return { lines: lines.length };
}

export async function discardStockTake(ctx: PosContext): Promise<void> {
  const take = await currentStockTake(ctx);
  if (take) await clearTake(ctx.db, take.takeId);
  await setLocalSetting(ctx.db, STOCK_TAKE_KEY, "");
}

/** When this device last synced with its hub; null without a hub or before the first sync. */
export async function lastPulledAt(ctx: PosContext): Promise<string | null> {
  if (!(await hubConnection(ctx.db))) return null;
  return (await getLocalSetting(ctx.db, SYNC_KEYS.lastSyncAt)) || null;
}

/** Whether the take should warn that unsynced sales may be counted twice. */
export function syncWarning(lastSync: string | null, onHub: boolean, now: Date): boolean {
  if (!onHub) return false;
  if (!lastSync) return true;
  return now.getTime() - new Date(lastSync).getTime() > SYNC_WARNING_MS;
}

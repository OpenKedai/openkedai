import {
  type AnyEvent,
  isStockReason,
  MAX_STOCK_LINES,
  MAX_STOCK_QUANTITY,
  type StockReason,
  type StockRow,
  type StockState,
  stockState,
} from "@openkedai/core";
import {
  listStaff,
  loadCatalog,
  newId,
  type Outlet,
  type Product,
  type StaffMember,
  stockHistoryOf,
  stockLevels,
  variantGroups,
} from "@openkedai/db";
import { assertCanSell } from "./attendance";
import { currentOutlet, type PosContext, scopeOf } from "./context";
import type { HubConnection } from "./hub";
import { hubHas } from "./hub-features";
import { ROLE_RANK } from "./price-entry";
import { foldText } from "./search";

/**
 * Stock on the device (ADR 0040): levels from the projection, and receiving, adjusting and
 * one-line counts written as stock events. No cost ever reaches a device.
 */

export type StockView = { product: Product; onHand: number; state: StockState };
export type StockFilter = "all" | "low" | "negative";

/**
 * Whether this till shows anything about stock: always on its own (a single-device shop keeps
 * stock without a hub), and with a hub only when the hub lists `stock`. An older hub refuses
 * the catalog columns stock sets (the layer below's handoff), so its tills hide them all.
 */
export function stockShown(hub: HubConnection | null): boolean {
  return hub === null || hubHas(hub, "stock");
}

/** Whether `staff` may receive, adjust and count under the outlet's `stockRole`. */
export function mayManageStockAs(
  outlet: Pick<Outlet, "stockRole">,
  staff: Pick<StaffMember, "role">,
): boolean {
  const lowest = ROLE_RANK[outlet.stockRole] ?? ROLE_RANK.manager;
  return (ROLE_RANK[staff.role] ?? -1) >= lowest;
}

export async function mayManageStock(ctx: PosContext, staffId: string): Promise<boolean> {
  const [outlet, members] = await Promise.all([
    currentOutlet(ctx),
    listStaff(ctx.db, scopeOf(ctx)),
  ]);
  const member = members.find((candidate) => candidate.id === staffId);
  return member !== undefined && mayManageStockAs(outlet, member);
}

/** Thrown when someone the outlet's `stockRole` doesn't allow tries to change stock. */
export class StockNotAllowedError extends Error {
  constructor() {
    super("You may not change stock in this shop");
    this.name = "StockNotAllowedError";
  }
}

/** A stock write refused before anything is written. */
export class StockInputError extends Error {
  readonly problem: "unknown" | "untracked" | "quantity" | "reason" | "note" | "empty" | "twice";
  readonly productId: string | undefined;
  constructor(problem: StockInputError["problem"], productId?: string) {
    super(`Stock input refused: ${problem}${productId ? ` (${productId})` : ""}`);
    this.name = "StockInputError";
    this.problem = problem;
    this.productId = productId;
  }
}

async function assertMayManage(ctx: PosContext, staffId: string): Promise<void> {
  if (!(await mayManageStock(ctx, staffId))) throw new StockNotAllowedError();
  await assertCanSell(ctx, staffId);
}

/** On hand per product id; a product without stock rows has 0. */
export async function onHandOf(
  ctx: PosContext,
  productIds: readonly string[],
): Promise<Map<string, number>> {
  const levels = await stockLevels(ctx.db, scopeOf(ctx), productIds);
  return new Map(productIds.map((id) => [id, levels.get(id) ?? 0]));
}

/** Tracked products that are sold themselves (not parents with variants), with their levels. */
export async function stockList(
  ctx: PosContext,
  products: readonly Product[],
  parents: ReadonlySet<string>,
  filter: StockFilter = "all",
  query = "",
): Promise<StockView[]> {
  const tracked = products.filter((product) => product.trackStock && !parents.has(product.id));
  const levels = await onHandOf(
    ctx,
    tracked.map((product) => product.id),
  );
  const words = foldText(query).split(" ").filter(Boolean);
  return tracked
    .map((product) => {
      const onHand = levels.get(product.id) ?? 0;
      return { product, onHand, state: stockState(onHand, product.lowStock) };
    })
    .filter((view) =>
      filter === "low" ? view.state !== "ok" : filter === "negative" ? view.onHand < 0 : true,
    )
    .filter(({ product }) => {
      if (words.length === 0) return true;
      const text = foldText([product.name, product.sku ?? "", ...product.barcodes].join(" "));
      return words.every((word) => text.includes(word));
    });
}

/** Refuses unknown, untracked or repeated products, and parents with variants (not sold). */
async function stockProducts(ctx: PosContext, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) throw new StockInputError("empty");
  if (new Set(ids).size !== ids.length) throw new StockInputError("twice");
  const { products } = await loadCatalog(ctx.db, scopeOf(ctx));
  const groups = variantGroups(products);
  const byId = new Map(products.map((product) => [product.id, product]));
  for (const id of ids) {
    const product = byId.get(id);
    if (!product || groups.has(id)) throw new StockInputError("unknown", id);
    if (!product.trackStock) throw new StockInputError("untracked", id);
  }
}

function chunked<T>(lines: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let at = 0; at < lines.length; at += MAX_STOCK_LINES) {
    out.push(lines.slice(at, at + MAX_STOCK_LINES));
  }
  return out;
}

const amountOk = (value: number, min: number) =>
  Number.isSafeInteger(value) && value >= min && Math.abs(value) <= MAX_STOCK_QUANTITY;

/**
 * Brings the projection up to date after a stock write: awaited, unless the first pass is
 * still running (minutes on a cheap tablet), when it goes on in the background.
 */
async function settle(ctx: PosContext): Promise<void> {
  if (ctx.stock.status().rebuilding) ctx.stock.kick();
  else await ctx.stock.catchUp();
}

async function write(ctx: PosContext, events: AnyEvent[]): Promise<void> {
  await ctx.events.append(events);
  await settle(ctx);
}

const text = (value: string | undefined, max: number) => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? undefined : trimmed.slice(0, max);
};

/** Goods received: one `stock.received` per 500 lines. */
export async function receiveStock(
  ctx: PosContext,
  staffId: string,
  input: {
    lines: readonly { productId: string; quantity: number }[];
    supplier?: string;
    reference?: string;
    note?: string;
  },
): Promise<void> {
  await assertMayManage(ctx, staffId);
  await stockProducts(
    ctx,
    input.lines.map((line) => line.productId),
  );
  for (const line of input.lines) {
    if (!amountOk(line.quantity, 1)) throw new StockInputError("quantity", line.productId);
  }
  const supplier = text(input.supplier, 200);
  const reference = text(input.reference, 100);
  const note = text(input.note, 500);
  await write(
    ctx,
    chunked(input.lines).map((lines) =>
      ctx.createEvent(
        "stock.received",
        {
          movementId: newId(),
          lines: lines.map(({ productId, quantity }) => ({ productId, quantity })),
          ...(supplier && { supplier }),
          ...(reference && { reference }),
          ...(note && { note }),
        },
        { staffId },
      ),
    ),
  );
}

/** An adjustment with a reason; "other" needs a note (as the back office asks). */
export async function adjustStock(
  ctx: PosContext,
  staffId: string,
  input: {
    lines: readonly { productId: string; delta: number }[];
    reason: StockReason;
    note?: string;
  },
): Promise<void> {
  await assertMayManage(ctx, staffId);
  if (!isStockReason(input.reason)) throw new StockInputError("reason");
  const note = text(input.note, 500);
  if (input.reason === "other" && !note) throw new StockInputError("note");
  await stockProducts(
    ctx,
    input.lines.map((line) => line.productId),
  );
  for (const line of input.lines) {
    if (!amountOk(line.delta, -MAX_STOCK_QUANTITY) || line.delta === 0) {
      throw new StockInputError("quantity", line.productId);
    }
  }
  await write(
    ctx,
    chunked(input.lines).map((lines) =>
      ctx.createEvent(
        "stock.adjusted",
        {
          movementId: newId(),
          lines: lines.map(({ productId, delta }) => ({ productId, delta })),
          reason: input.reason,
          ...(note && { note }),
        },
        { staffId },
      ),
    ),
  );
}

/**
 * Counts written as `stock.counted` (a stock take, or one product's count when tracking is
 * switched on): each line's `expected` as this device knows it now, so the level becomes the
 * count. Lines keep the `expected` they were given (a stock take captures it when counted).
 */
export async function writeCounts(
  ctx: PosContext,
  staffId: string,
  input: {
    takeId: string;
    lines: readonly { productId: string; counted: number; expected: number }[];
    source: "device" | "product";
    note?: string;
  },
): Promise<void> {
  await assertMayManage(ctx, staffId);
  await stockProducts(
    ctx,
    input.lines.map((line) => line.productId),
  );
  for (const line of input.lines) {
    if (!amountOk(line.counted, 0)) throw new StockInputError("quantity", line.productId);
  }
  const note = text(input.note, 500);
  await write(
    ctx,
    chunked(input.lines).map((lines) =>
      ctx.createEvent(
        "stock.counted",
        {
          takeId: input.takeId,
          lines: lines.map(({ productId, counted, expected }) => ({
            productId,
            counted,
            expected,
          })),
          source: input.source,
          ...(note && { note }),
        },
        { staffId },
      ),
    ),
  );
}

/** One product's count now: `expected` read after catching up. */
export async function setStockCount(
  ctx: PosContext,
  staffId: string,
  productId: string,
  counted: number,
  source: "device" | "product",
): Promise<void> {
  await ctx.stock.catchUp();
  const expected = (await onHandOf(ctx, [productId])).get(productId) ?? 0;
  await writeCounts(ctx, staffId, {
    takeId: newId(),
    lines: [{ productId, counted, expected }],
    source,
  });
}

/** A product's movements, newest first, 50 at a time. */
export function stockHistory(
  ctx: PosContext,
  productId: string,
  before?: string,
): Promise<{ rows: StockRow[]; more: boolean }> {
  return stockHistoryOf(ctx.db, scopeOf(ctx), productId, {
    ...(before !== undefined && { before }),
    limit: 50,
  });
}

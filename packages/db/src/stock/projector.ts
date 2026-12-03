/**
 * The stock projection (ADR 0040): `stock_levels` and `stock_history`, kept beside the event log
 * on every device and the hub and caught up from a cursor.
 *
 * Each batch of events after the cursor:
 * 1. Stock events become rows (core's `stockEventRows`).
 * 2. Each order with events in the batch is recomputed: its old rows are replaced by core's
 *    `orderStockRows` of the order replayed from its events up to the batch's end (none until it
 *    is closed). So a late event reaching an order that already moved stock changes it exactly
 *    once, and what a batch writes depends only on the log up to its end.
 * 3. Each product's level changes by its new rows less its old ones.
 *
 * There is no transaction (the db package spans sync and async drivers). Instead a batch is
 * repeatable: before writing, the projection's state records the batch (where it starts and how
 * many events it has, so a repeat reads exactly the same events); a level row records the batch
 * that last changed it and is never changed twice by one batch; rows have ids made from what they
 * record; and the cursor moves last. A batch cut short at any point and run again gives the same
 * tables as one that wasn't.
 */
import {
  type AnyEvent,
  isExtensionEvent,
  isStockEvent,
  type OrderEvent,
  orderStockRows,
  replayOrder,
  type StockRow,
  stockEventRows,
} from "@openkedai/core";
import { inArray, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import type { EventStore } from "../event-store/types";
import { getLocalSetting, setLocalSetting } from "../repos/local";
import { stockHistory, stockLevels } from "../schema";
import { chunks, fromHistoryRow, toHistoryRow } from "./rows";

/** Raised when the projection's rules change: every device and the hub rebuild once. */
export const STOCK_PROJECTION_VERSION = 1;
/** The `local_settings` key holding the projection's version, cursor and the batch in progress. */
export const STOCK_KEYS = { state: "stock.projection" } as const;

export type StockProjectorStatus = {
  /** Reading the whole log again (the update to M16, or a new projection version). */
  rebuilding: boolean;
  /** Events read by the current or last run. */
  processed: number;
  /** A run is going on. */
  behind: boolean;
};

export type StockProjector = {
  /**
   * Reads the events after the cursor and applies them. Single-flight: a call while a run goes
   * on joins it, and the run reads again before finishing, so every event stored before the
   * call is applied when it resolves.
   */
  catchUp(): Promise<{ processed: number; rebuilt: boolean }>;
  status(): StockProjectorStatus;
};

type State = {
  version: number;
  cursor: number;
  /** The batch being written: it starts at `cursor` and has `count` events, ending at `end`. */
  pending?: { count: number; end: number };
};

const DEFAULT_BATCH = 500;
/** Ids per `IN (…)`, and rows per insert: under SQLite's lowest variable limit (999). */
const IN_CHUNK = 500;
const HISTORY_ROWS = 50;
const LEVEL_ROWS = 100;

export function createStockProjector(
  db: SqliteDatabase,
  store: EventStore,
  options: {
    batch?: number;
    now?: () => Date;
    onProgress?: (status: StockProjectorStatus) => void;
  } = {},
): StockProjector {
  const batch = options.batch ?? DEFAULT_BATCH;
  const now = options.now ?? (() => new Date());
  let status: StockProjectorStatus = { rebuilding: false, processed: 0, behind: false };
  let running: Promise<{ processed: number; rebuilt: boolean }> | null = null;
  let again = false;

  const report = (change: Partial<StockProjectorStatus>) => {
    status = { ...status, ...change };
    options.onProgress?.(status);
  };

  async function readState(): Promise<State | null> {
    const text = await getLocalSetting(db, STOCK_KEYS.state);
    if (text === undefined) return null;
    try {
      return JSON.parse(text) as State;
    } catch {
      return null;
    }
  }

  const writeState = (state: State) => setLocalSetting(db, STOCK_KEYS.state, JSON.stringify(state));

  async function rebuild(): Promise<State> {
    await db.delete(stockHistory);
    await db.delete(stockLevels);
    const state = { version: STOCK_PROJECTION_VERSION, cursor: 0 };
    await writeState(state);
    return state;
  }

  async function pass(base: number): Promise<{ processed: number; rebuilt: boolean }> {
    let state = await readState();
    const rebuilt = state?.version !== STOCK_PROJECTION_VERSION;
    if (rebuilt) state = await rebuild();
    let current = state as State;
    report({ rebuilding: rebuilt || status.rebuilding, behind: true, processed: base });
    let processed = 0;
    for (;;) {
      const repeat = current.pending;
      const limit = repeat ? repeat.count : batch;
      const read = await store.since(current.cursor, limit);
      if (read.events.length === 0) break;
      await applyBatch(read.events, current, read.cursor);
      current = { version: STOCK_PROJECTION_VERSION, cursor: read.cursor };
      await writeState(current);
      processed += read.events.length;
      report({ processed: base + processed });
      if (!repeat && read.events.length < limit) break;
    }
    return { processed, rebuilt };
  }

  async function applyBatch(events: readonly AnyEvent[], state: State, end: number) {
    const stockRows = events.filter(isStockEvent).flatMap(stockEventRows);
    const orderIds = [
      ...new Set(
        events.flatMap((event) =>
          !isExtensionEvent(event) && event.orderId ? [event.orderId] : [],
        ),
      ),
    ];
    // Every order with events in the batch is replayed; one not closed yet gives no rows.
    const recompute = orderIds;
    const orderRows = await rowsOfOrders(recompute, end);
    const oldRows = [
      ...(await historyWhere(stockHistory.orderId, recompute)),
      ...(await historyWhere(
        stockHistory.id,
        stockRows.map((row) => row.id),
      )),
    ];
    const changes = levelChanges([...stockRows, ...orderRows], oldRows);

    await writeState({ ...state, pending: { count: events.length, end } });
    const at = now().toISOString();
    for (const rows of chunks(changes, LEVEL_ROWS)) {
      await db
        .insert(stockLevels)
        .values(rows.map((row) => ({ ...row, appliedThrough: end, updatedAt: at })))
        .onConflictDoUpdate({
          target: [stockLevels.outletId, stockLevels.productId],
          set: {
            onHand: sql`${stockLevels.onHand} + excluded.on_hand`,
            appliedThrough: sql`excluded.applied_through`,
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: sql`${stockLevels.appliedThrough} < excluded.applied_through`,
        });
    }
    for (const ids of chunks(recompute, IN_CHUNK)) {
      await db.delete(stockHistory).where(inArray(stockHistory.orderId, ids));
    }
    for (const rows of chunks([...stockRows, ...orderRows], HISTORY_ROWS)) {
      await db.insert(stockHistory).values(rows.map(toHistoryRow)).onConflictDoNothing();
    }
  }

  async function rowsOfOrders(orderIds: readonly string[], through: number): Promise<StockRow[]> {
    if (orderIds.length === 0) return [];
    const byOrder = new Map<string, OrderEvent[]>();
    for (const event of await store.forOrders(orderIds, through)) {
      const orderEvent = event as OrderEvent;
      const list = byOrder.get(orderEvent.orderId);
      if (list) list.push(orderEvent);
      else byOrder.set(orderEvent.orderId, [orderEvent]);
    }
    return [...byOrder.values()].flatMap((list) => {
      const order = replayOrder(list);
      return order ? orderStockRows(order) : [];
    });
  }

  async function historyWhere(
    column: typeof stockHistory.orderId | typeof stockHistory.id,
    values: readonly string[],
  ): Promise<StockRow[]> {
    const found: StockRow[] = [];
    for (const list of chunks(values, IN_CHUNK)) {
      const rows = await db.select().from(stockHistory).where(inArray(column, list));
      found.push(...rows.map(fromHistoryRow));
    }
    return found;
  }

  return {
    catchUp() {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        let processed = 0;
        let rebuilt = false;
        try {
          do {
            again = false;
            const result = await pass(processed);
            processed += result.processed;
            rebuilt ||= result.rebuilt;
          } while (again);
          return { processed, rebuilt };
        } finally {
          running = null;
          report({ behind: false, rebuilding: false });
        }
      })();
      return running;
    },
    status: () => status,
  };
}

type LevelChange = { tenantId: string; outletId: string; productId: string; onHand: number };

/**
 * Each product's change: its new rows' deltas less its old rows'. A product whose change is zero
 * is kept: its level row is still stamped with the batch, since a repeat of the batch after its
 * old rows were deleted would otherwise see a change for it.
 */
function levelChanges(newRows: readonly StockRow[], oldRows: readonly StockRow[]): LevelChange[] {
  const changes = new Map<string, LevelChange>();
  const add = (row: StockRow, sign: number) => {
    const key = `${row.outletId}\0${row.productId}`;
    const change = changes.get(key) ?? {
      tenantId: row.tenantId,
      outletId: row.outletId,
      productId: row.productId,
      onHand: 0,
    };
    change.onHand += sign * row.delta;
    changes.set(key, change);
  };
  for (const row of newRows) add(row, 1);
  for (const row of oldRows) add(row, -1);
  return [...changes.values()];
}

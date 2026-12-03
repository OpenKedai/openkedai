/** Helpers for the stock projection's tests: reading its tables, the reference, failing writes. */
import {
  type AnyEvent,
  isStockEvent,
  type OrderEvent,
  orderStockRows,
  replayOrder,
  type StockRow,
  stockEventRows,
  stockLevelsOf,
} from "@openkedai/core";
import { asc } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { stockHistory, stockLevels } from "../schema";
import { fromHistoryRow } from "./rows";

export type Tables = { levels: [string, number][]; history: StockRow[] };

const byId = (a: StockRow, b: StockRow) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The projection's tables: levels other than zero (no row means zero), history by id. */
export async function readTables(db: SqliteDatabase): Promise<Tables> {
  const levels = await db
    .select()
    .from(stockLevels)
    .orderBy(asc(stockLevels.outletId), asc(stockLevels.productId));
  const history = await db.select().from(stockHistory).orderBy(asc(stockHistory.id));
  return {
    levels: levels
      .filter((row) => row.onHand !== 0)
      .map((row): [string, number] => [`${row.outletId}\0${row.productId}`, row.onHand]),
    history: history.map(fromHistoryRow),
  };
}

/** What the tables must hold for these events, from core alone: every order replayed whole. */
export function referenceTables(events: readonly AnyEvent[]): Tables {
  const orders = new Map<string, OrderEvent[]>();
  for (const event of events) {
    if (event.orderId === undefined) continue;
    const list = orders.get(event.orderId) ?? [];
    list.push(event as OrderEvent);
    orders.set(event.orderId, list);
  }
  const rows = [
    ...events.filter(isStockEvent).flatMap(stockEventRows),
    ...[...orders.values()].flatMap((list) => {
      const order = replayOrder(list);
      return order ? orderStockRows(order) : [];
    }),
  ].sort(byId);
  const levels = [...stockLevelsOf(rows)]
    .filter(([, onHand]) => onHand !== 0)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return { levels, history: rows };
}

/** Thrown by `failingAfter` to stand for the app being killed. */
export class Killed extends Error {}

/**
 * The same database, except that the write statement after the first `writes` throws before it
 * runs, as if the app were killed there. Statements are atomic, so this is every place a run can
 * stop. `writes: Infinity` never fails.
 */
export function failingAfter(db: SqliteDatabase, writes: number): SqliteDatabase {
  let count = 0;
  return new Proxy(db, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (property !== "insert" && property !== "delete" && property !== "update") return value;
      return (...args: unknown[]) => {
        count += 1;
        if (count > writes) throw new Killed(`killed before write ${count}`);
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

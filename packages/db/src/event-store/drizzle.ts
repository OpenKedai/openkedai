import { type AnyEvent, type Event, isExtensionEvent } from "@openkedai/core";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  max,
  notInArray,
  sql,
} from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { events } from "../schema";
import type { AppendResult, EventStore } from "./types";

/** Any Drizzle SQLite database: better-sqlite3 on the server, expo-sqlite on devices. */
export type SqliteDatabase = BaseSQLiteDatabase<"sync" | "async", unknown>;

/** Rows per INSERT; keeps every statement under SQLite's lowest variable limit (999). */
const BATCH = 50;

type Row = typeof events.$inferSelect;

/**
 * An `EventStore` on Drizzle. Each insert is one `INSERT … ON CONFLICT DO NOTHING
 * RETURNING id` statement, so it is atomic without a transaction, and the
 * returned ids are exactly the newly stored events.
 */
export function createDrizzleEventStore(db: SqliteDatabase): EventStore {
  return {
    async append(batch) {
      const inserted = new Set<string>();
      for (let start = 0; start < batch.length; start += BATCH) {
        const rows = batch.slice(start, start + BATCH).map(toRow);
        const stored = await db
          .insert(events)
          .values(rows)
          .onConflictDoNothing({ target: events.id })
          .returning({ id: events.id });
        for (const { id } of stored) inserted.add(id);
      }
      return splitResult(batch, inserted);
    },

    async get(id) {
      const [row] = await db.select().from(events).where(eq(events.id, id)).limit(1);
      return row && fromRow(row);
    },

    async forOrder(orderId) {
      const rows = await db
        .select()
        .from(events)
        .where(eq(events.orderId, orderId))
        .orderBy(asc(events.id));
      return rows.map(fromRow) as Event[];
    },

    async forOrders(orderIds, through) {
      const found: Row[] = [];
      for (const ids of chunks(unique(orderIds), IN_CHUNK)) {
        found.push(
          ...(await db
            .select()
            .from(events)
            .where(and(inArray(events.orderId, ids), lte(events.seq, through)))),
        );
      }
      found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return found.map(fromRow) as Event[];
    },

    async since(after, limit) {
      const rows = await db
        .select()
        .from(events)
        .where(gt(events.seq, after))
        .orderBy(asc(events.seq))
        .limit(limit);
      return { events: rows.map(fromRow), cursor: rows.at(-1)?.seq ?? after };
    },

    async lastDeviceSeq(deviceId) {
      const [row] = await db
        .select({ last: max(events.deviceSeq) })
        .from(events)
        .where(eq(events.deviceId, deviceId));
      return row?.last ?? 0;
    },

    async openOrderIds() {
      const closed = db
        .select({ orderId: events.orderId })
        .from(events)
        .where(
          and(inArray(events.type, ["order.closed", "order.cancelled"]), isNotNull(events.orderId)),
        );
      const rows = await db
        .select({ orderId: events.orderId })
        .from(events)
        .where(and(eq(events.type, "order.opened"), notInArray(events.orderId, closed)))
        .orderBy(asc(events.id));
      return [...new Set(rows.map((row) => row.orderId as string))];
    },

    async closedOrderIds(since) {
      const rows = await db
        .select({ orderId: events.orderId })
        .from(events)
        .where(and(eq(events.type, "order.closed"), gte(events.occurredAt, since)))
        .orderBy(desc(events.occurredAt), desc(events.id));
      return [...new Set(rows.map((row) => row.orderId as string))];
    },

    async receiptOrderIds({ ending, fromDate, toDate, limit }) {
      const end = new Date(`${toDate}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      const number = sql`json_extract(${events.payload}, '$.receiptNumber')`;
      const rows = await db
        .select({ orderId: events.orderId })
        .from(events)
        .where(
          and(
            inArray(events.type, ["order.closed", "order.part_closed"]),
            gte(events.occurredAt, fromDate),
            lt(events.occurredAt, end.toISOString().slice(0, 10)),
            // No LIKE: `%` and `_` in an outlet code are plain characters.
            sql`substr(${number}, -length(${ending})) = ${ending}`,
          ),
        )
        .orderBy(desc(events.occurredAt), desc(events.id));
      return [...new Set(rows.map((row) => row.orderId as string))].slice(0, limit);
    },

    async kitchenOrderIds(since) {
      const rows = await db
        .select({ orderId: events.orderId })
        .from(events)
        .where(
          and(
            inArray(events.type, ["order.sent_to_kitchen", "order.items_moved_in"]),
            gte(events.occurredAt, since),
          ),
        )
        .orderBy(asc(events.occurredAt), asc(events.id));
      return [...new Set(rows.map((row) => row.orderId as string))];
    },

    async forShift(shiftId) {
      const rows = await db
        .select()
        .from(events)
        .where(eq(events.shiftId, shiftId))
        .orderBy(asc(events.id));
      return rows.map(fromRow) as Event[];
    },

    async ofTypes(types, since) {
      if (types.length === 0) return [];
      const rows = await db
        .select()
        .from(events)
        .where(and(inArray(events.type, [...types]), gte(events.occurredAt, since)))
        .orderBy(asc(events.id));
      return rows.map(fromRow);
    },

    async shiftIds(deviceId, limit) {
      const rows = await db
        .select({ shiftId: events.shiftId })
        .from(events)
        .where(and(eq(events.type, "shift.opened"), eq(events.deviceId, deviceId)))
        .orderBy(desc(events.deviceSeq))
        .limit(limit);
      return rows.map((row) => row.shiftId as string);
    },
  };
}

/** Ids per `IN (…)`: under SQLite's lowest variable limit (999). */
const IN_CHUNK = 500;

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < values.length; start += size) {
    result.push(values.slice(start, start + size));
  }
  return result;
}

function splitResult(batch: readonly AnyEvent[], inserted: ReadonlySet<string>): AppendResult {
  const result: AppendResult = { inserted: [], duplicates: [] };
  const seen = new Set<string>();
  for (const { id } of batch) {
    const isNew = inserted.has(id) && !seen.has(id);
    (isNew ? result.inserted : result.duplicates).push(id);
    seen.add(id);
  }
  return result;
}

function toRow(event: AnyEvent): typeof events.$inferInsert {
  return {
    id: event.id,
    type: event.type,
    schemaVersion: event.schemaVersion,
    tenantId: event.tenantId,
    outletId: event.outletId,
    deviceId: event.deviceId,
    staffId: event.staffId,
    orderId: event.orderId ?? null,
    shiftId: shiftIdOf(event),
    deviceSeq: event.deviceSeq,
    occurredAt: event.occurredAt,
    receivedAt: event.receivedAt ?? null,
    payload: event.payload,
  };
}

/** Only core events are filed under a shift; a plugin's payload can't add to a Z-report. */
function shiftIdOf(event: AnyEvent): string | null {
  if (isExtensionEvent(event)) return null;
  const { shiftId } = event.payload as { shiftId?: unknown };
  return typeof shiftId === "string" ? shiftId : null;
}

/** Rows were validated before they were stored, so they are trusted here. */
function fromRow(row: Row): AnyEvent {
  return {
    id: row.id,
    type: row.type,
    schemaVersion: row.schemaVersion,
    tenantId: row.tenantId,
    outletId: row.outletId,
    deviceId: row.deviceId,
    staffId: row.staffId,
    ...(row.orderId !== null && { orderId: row.orderId }),
    deviceSeq: row.deviceSeq,
    occurredAt: row.occurredAt,
    ...(row.receivedAt !== null && { receivedAt: row.receivedAt }),
    payload: row.payload,
  } as AnyEvent;
}

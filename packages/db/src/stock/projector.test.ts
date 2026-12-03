import { type AnyEvent, sen } from "@openkedai/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventStore } from "../event-store/types";
import { getLocalSetting, setLocalSetting } from "../repos/local";
import { stockHistoryOf, stockLevels } from "../repos/stock";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import { randomLog } from "./log.testkit";
import { createStockProjector, STOCK_KEYS, STOCK_PROJECTION_VERSION } from "./projector";
import { failingAfter, Killed, readTables, referenceTables } from "./projector.testkit";

let open: OpenDatabase;
beforeEach(async () => {
  open = await openDatabase(":memory:");
});
afterEach(() => open.close());

const scope = { tenantId: "t1", outletId: "kl1" };
let n = 0;
function ev(type: string, payload: object, extra: Partial<AnyEvent> = {}): AnyEvent {
  n += 1;
  return {
    id: `01K${String(n).padStart(23, "0")}`,
    type,
    schemaVersion: 1,
    tenantId: "t1",
    outletId: "kl1",
    deviceId: "dev-1",
    staffId: "staff-1",
    deviceSeq: n,
    occurredAt: `2026-12-02T09:${String(n).padStart(2, "0")}:00+08:00`,
    payload,
    ...extra,
  } as AnyEvent;
}
const opened = (orderId: string) =>
  ev(
    "order.opened",
    {
      channel: "retail",
      pricing: "inclusive",
      serviceChargeBasisPoints: 0,
      serviceChargeBase: "before_tax",
    },
    { orderId },
  );
const added = (orderId: string, lineId: string, productId: string, quantity = 1, extra = {}) =>
  ev(
    "order.item_added",
    {
      lineId,
      productId,
      name: productId,
      unitPrice: sen(500),
      quantity,
      modifiers: [],
      tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
      serviceCharge: false,
      ...extra,
    },
    { orderId },
  );
const closed = (orderId: string) =>
  ev("order.closed", { receiptNumber: `R-${orderId}` }, { orderId });
const received = (productId: string, quantity: number) =>
  ev("stock.received", { movementId: `m${n}`, lines: [{ productId, quantity }] });

describe("the stock projection (ADR 0040)", () => {
  it("one pass over a log equals core's rows from every order replayed whole", async () => {
    const log = randomLog(7, { orders: 60, stockEvents: 15 });
    await open.events.append(log.all);
    const result = await createStockProjector(open.db, open.events).catchUp();
    expect(result).toEqual({ processed: log.all.length, rebuilt: true });
    expect(await readTables(open.db)).toEqual(referenceTables(log.all));
  });

  it("receives, sells and refunds back on the shelf, then reads levels and history", async () => {
    const projector = createStockProjector(open.db, open.events);
    await open.events.append([received("tee", 10_000), opened("o1"), added("o1", "l1", "tee", 2)]);
    await projector.catchUp();
    // An open order moves nothing.
    expect(await stockLevels(open.db, scope)).toEqual(new Map([["tee", 10_000]]));
    await open.events.append([closed("o1")]);
    await projector.catchUp();
    expect(await stockLevels(open.db, scope, ["tee", "other"])).toEqual(new Map([["tee", 8000]]));
    await open.events.append([
      ev(
        "order.refunded",
        {
          refundId: "r1",
          method: "cash",
          amount: sen(500),
          reason: "Changed mind",
          lines: [{ lineId: "l1", quantity: 1, net: sen(500), tax: sen(0), serviceCharge: sen(0) }],
        },
        { orderId: "o1" },
      ),
    ]);
    await projector.catchUp();
    expect((await stockLevels(open.db, scope)).get("tee")).toBe(9000);
    const page = await stockHistoryOf(open.db, scope, "tee", { limit: 2 });
    expect(page.rows.map((row) => [row.kind, row.delta])).toEqual([
      ["refund", 1000],
      ["sale", -2000],
    ]);
    expect(page.more).toBe(true);
  });

  it("starts with nothing new by reading one setting and one page of events", async () => {
    await open.events.append(randomLog(3).all);
    await createStockProjector(open.db, open.events).catchUp();
    const store: EventStore = {
      ...open.events,
      since: vi.fn(open.events.since),
      forOrder: vi.fn(open.events.forOrder),
      forOrders: vi.fn(open.events.forOrders),
    };
    const select = vi.spyOn(open.db, "select");
    expect(await createStockProjector(open.db, store).catchUp()).toEqual({
      processed: 0,
      rebuilt: false,
    });
    expect(store.since).toHaveBeenCalledTimes(1);
    expect(store.forOrder).not.toHaveBeenCalled();
    expect(store.forOrders).not.toHaveBeenCalled();
    // The setting itself (the events page goes through the store).
    expect(select).toHaveBeenCalledTimes(2);
  });

  it("a late line reaching an order that already moved stock changes its sale once", async () => {
    const projector = createStockProjector(open.db, open.events);
    const late = added("o1", "l2", "tee", 3);
    await open.events.append([opened("o1"), added("o1", "l1", "tee"), closed("o1")]);
    await projector.catchUp();
    expect((await stockLevels(open.db, scope)).get("tee")).toBe(-1000);
    await open.events.append([late]);
    await projector.catchUp();
    expect((await stockLevels(open.db, scope)).get("tee")).toBe(-4000);
    // Its copy arriving again changes nothing.
    await open.events.append([late, opened("o2")]);
    await projector.catchUp();
    expect((await stockLevels(open.db, scope)).get("tee")).toBe(-4000);
    expect((await readTables(open.db)).history.map((row) => row.id)).toEqual([
      "o1:l1:sale",
      "o1:l2:sale",
    ]);
  });

  it("counts a count as counted − expected, so a sale during the count counts once", async () => {
    const projector = createStockProjector(open.db, open.events);
    await open.events.append([received("tee", 10_000)]);
    await projector.catchUp();
    // The counter's device expects 10; meanwhile another device sells 1 (shelf: 9); they count 9.
    const count = ev("stock.counted", {
      takeId: "take-1",
      lines: [{ productId: "tee", counted: 9000, expected: 9000 }],
      source: "device",
    });
    await open.events.append([opened("o1"), added("o1", "l1", "tee"), closed("o1"), count]);
    await projector.catchUp();
    expect((await stockLevels(open.db, scope)).get("tee")).toBe(9000);
  });

  it("rebuilds once when the projection version changes", async () => {
    const log = randomLog(11);
    await open.events.append(log.all);
    await createStockProjector(open.db, open.events).catchUp();
    await setLocalSetting(open.db, STOCK_KEYS.state, JSON.stringify({ version: 0, cursor: 5 }));
    const again = await createStockProjector(open.db, open.events, { batch: 7 }).catchUp();
    expect(again.rebuilt).toBe(true);
    expect(await readTables(open.db)).toEqual(referenceTables(log.all));
    expect(JSON.parse((await getLocalSetting(open.db, STOCK_KEYS.state)) ?? "")).toEqual({
      version: STOCK_PROJECTION_VERSION,
      cursor: log.all.length,
    });
    // An unreadable state is a new projection too.
    await setLocalSetting(open.db, STOCK_KEYS.state, "{");
    expect((await createStockProjector(open.db, open.events).catchUp()).rebuilt).toBe(true);
    expect(await readTables(open.db)).toEqual(referenceTables(log.all));
  });

  it("a run killed before any write and run again gives the same tables", async () => {
    const log = randomLog(5, { orders: 30 });
    const first = log.all.slice(0, 80);
    await open.events.append(first);
    await createStockProjector(open.db, open.events, { batch: 9 }).catchUp();
    await open.events.append(log.all.slice(80));
    for (let writes = 0; ; writes++) {
      const before = await readTables(open.db);
      const state = await getLocalSetting(open.db, STOCK_KEYS.state);
      const killed = await createStockProjector(failingAfter(open.db, writes), open.events, {
        batch: 9,
      })
        .catchUp()
        .then(
          () => false,
          (error: unknown) => {
            if (error instanceof Killed) return true;
            throw error;
          },
        );
      // More events arrive before the run is repeated: the repeat must still read the same batch.
      const extra = opened(`extra-${writes}`);
      await open.events.append([extra]);
      log.all.push(extra);
      await createStockProjector(open.db, open.events, { batch: 9 }).catchUp();
      expect(await readTables(open.db), `killed before write ${writes + 1}`).toEqual(
        referenceTables(log.all),
      );
      if (!killed) break;
      // Put things back as they were for the next stopping place.
      await rewind(before, state);
    }
  });

  it("joins a run already going, and reports its progress", async () => {
    const progress = vi.fn();
    await open.events.append(randomLog(9, { orders: 40 }).all);
    const projector = createStockProjector(open.db, open.events, {
      batch: 10,
      onProgress: progress,
    });
    const [a, b] = await Promise.all([projector.catchUp(), projector.catchUp()]);
    expect(a).toBe(b);
    expect(a.processed).toBeGreaterThan(0);
    expect(progress).toHaveBeenCalledWith(
      expect.objectContaining({ behind: true, rebuilding: true }),
    );
    expect(projector.status()).toEqual({
      behind: false,
      rebuilding: false,
      processed: a.processed,
    });
  });
});

/** Writes a copy of the tables and state back (the events stay: they are append-only). */
async function rewind(tables: Awaited<ReturnType<typeof readTables>>, state: string | undefined) {
  const { stockHistory, stockLevels: levels } = await import("../schema");
  const { toHistoryRow } = await import("./rows");
  await open.db.delete(stockHistory);
  await open.db.delete(levels);
  for (const row of tables.history) await open.db.insert(stockHistory).values(toHistoryRow(row));
  for (const [key, onHand] of tables.levels) {
    const [outletId, productId] = key.split("\0") as [string, string];
    await open.db
      .insert(levels)
      .values({ tenantId: "t1", outletId, productId, onHand, appliedThrough: 0, updatedAt: "" });
  }
  if (state !== undefined) await setLocalSetting(open.db, STOCK_KEYS.state, state);
}

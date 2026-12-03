/**
 * Large event logs for measuring the stock projection (ADR 0040): the perf test and the
 * resource budget (`scripts/sim/stock-budget.ts`). Exported as `@openkedai/db/stock-testing`;
 * never used by the apps.
 */
import { type AnyEvent, sen } from "@openkedai/core";
import type { SqliteDatabase } from "../event-store/drizzle";
import type { EventStore } from "../event-store/types";
import { createStockProjector } from "./projector";

const tax = { code: "SR6", kind: "standard" as const, rateBasisPoints: 600 };

/**
 * Appends `orders` closed orders of `lines` lines each (pieces, and every fifth line weighed),
 * from 3 devices over `products` products, with a receipt of stock every 200 orders and a refund
 * every 50. Returns the number of events.
 */
export async function appendSales(
  store: EventStore,
  options: { orders: number; lines?: number; products?: number; prefix?: string },
): Promise<number> {
  const lines = options.lines ?? 3;
  const products = options.products ?? 200;
  const prefix = options.prefix ?? "b";
  const seq = new Map<string, number>();
  let clock = 0;
  let pending: AnyEvent[] = [];
  let count = 0;
  const flush = async () => {
    await store.append(pending);
    count += pending.length;
    pending = [];
  };
  const write = (deviceId: string, type: string, payload: object, orderId?: string) => {
    clock += 1;
    const deviceSeq = (seq.get(deviceId) ?? 0) + 1;
    seq.set(deviceId, deviceSeq);
    pending.push({
      id: `01K${prefix}${String(clock).padStart(22, "0")}`,
      type,
      schemaVersion: 1,
      tenantId: "t1",
      outletId: "kl1",
      deviceId,
      staffId: "staff-1",
      ...(orderId !== undefined && { orderId }),
      deviceSeq,
      occurredAt: new Date(Date.UTC(2026, 0, 1) + clock * 1000).toISOString(),
      payload,
    } as AnyEvent);
  };
  for (let n = 0; n < options.orders; n++) {
    const deviceId = `dev-${(n % 3) + 1}`;
    if (n % 200 === 0) {
      write(deviceId, "stock.received", {
        movementId: `${prefix}m${n}`,
        lines: Array.from({ length: Math.min(products, 50) }, (_, p) => ({
          productId: `p${(n + p) % products}`,
          quantity: 100_000,
        })),
      });
    }
    const orderId = `${prefix}o${n}`;
    write(
      deviceId,
      "order.opened",
      {
        channel: "retail",
        pricing: "inclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
      orderId,
    );
    for (let l = 0; l < lines; l++) {
      const weighed = (n * lines + l) % 5 === 4;
      write(
        deviceId,
        "order.item_added",
        {
          lineId: `l${l}`,
          productId: `p${(n * 7 + l * 13) % products}`,
          name: "Item",
          unitPrice: sen(990),
          quantity: weighed ? 346 : 1 + (l % 2),
          modifiers: [],
          tax,
          serviceCharge: false,
          ...(weighed && { unit: "kg" }),
        },
        orderId,
      );
    }
    write(
      deviceId,
      "order.payment_recorded",
      { paymentId: `pay${n}`, method: "cash", amount: sen(2970), rounding: sen(0) },
      orderId,
    );
    write(deviceId, "order.closed", { receiptNumber: `R-${n}` }, orderId);
    if (n % 50 === 49) {
      write(
        deviceId,
        "order.refunded",
        {
          refundId: `r${n}`,
          method: "cash",
          amount: sen(990),
          reason: "Returned",
          lines: [{ lineId: "l0", quantity: 1, net: sen(990), tax: sen(0), serviceCharge: sen(0) }],
        },
        orderId,
      );
    }
    if (pending.length >= 1000) await flush();
  }
  await flush();
  return count;
}

/** One more sale of one line, as a device records it. */
export function oneSale(orderId: string, at: number): AnyEvent[] {
  const event = (n: number, type: string, payload: object): AnyEvent =>
    ({
      id: `01KZ${String(at).padStart(16, "0")}${String(n).padStart(6, "0")}`,
      type,
      schemaVersion: 1,
      tenantId: "t1",
      outletId: "kl1",
      deviceId: "dev-9",
      staffId: "staff-1",
      orderId,
      deviceSeq: at * 10 + n,
      occurredAt: new Date(Date.UTC(2027, 0, 1) + at * 1000).toISOString(),
      payload,
    }) as AnyEvent;
  return [
    event(1, "order.opened", {
      channel: "retail",
      pricing: "inclusive",
      serviceChargeBasisPoints: 0,
      serviceChargeBase: "before_tax",
    }),
    event(2, "order.item_added", {
      lineId: "l1",
      productId: "p1",
      name: "Item",
      unitPrice: sen(990),
      quantity: 1,
      modifiers: [],
      tax,
      serviceCharge: false,
    }),
    event(3, "order.closed", { receiptNumber: `R-${orderId}` }),
  ];
}

export type StockMeasure = {
  events: number;
  /** The first pass over the whole log (the update to M16). */
  firstPassMs: number;
  /** The highest resident memory seen during the first pass, in MB. */
  firstPassPeakMb: number;
  /** The catch-up after one more sale is recorded, median of 5. */
  saleMs: number;
  /** A new projector (an app start) with nothing new, median of 5. */
  startMs: number;
};

/** Measures the projection over a log already appended to `store` (see `appendSales`). */
export async function measureStockProjection(
  db: SqliteDatabase,
  store: EventStore,
  events: number,
): Promise<StockMeasure> {
  let peak = process.memoryUsage().rss;
  const timer = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 50);
  const projector = createStockProjector(db, store, {
    onProgress: () => {
      peak = Math.max(peak, process.memoryUsage().rss);
    },
  });
  const started = performance.now();
  await projector.catchUp();
  const firstPassMs = performance.now() - started;
  clearInterval(timer);
  const sales: number[] = [];
  for (let n = 1; n <= 5; n++) {
    await store.append(oneSale(`sale-${n}`, n));
    const at = performance.now();
    await projector.catchUp();
    sales.push(performance.now() - at);
  }
  const starts: number[] = [];
  for (let n = 0; n < 5; n++) {
    const at = performance.now();
    await createStockProjector(db, store).catchUp();
    starts.push(performance.now() - at);
  }
  const median = (values: number[]) => values.sort((a, b) => a - b)[2] as number;
  return {
    events,
    firstPassMs,
    firstPassPeakMb: peak / 1024 / 1024,
    saleMs: median(sales),
    startMs: median(starts),
  };
}

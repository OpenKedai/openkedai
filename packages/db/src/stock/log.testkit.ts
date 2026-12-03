/**
 * Seeded random event logs for the stock projection's tests: several devices selling pieces and
 * measured lines, with changes, voids, moves, split bills, closes, cancellations, refunds back on
 * the shelf or written off, lines added late by another device, and stock received, adjusted and
 * counted. Events are built as stored (not validated): the projection reads them as they are.
 */
import {
  type AnyEvent,
  type Event,
  type EventPayloads,
  type EventType,
  type OrderEvent,
  refundableQuantities,
  replayOrder,
  sen,
} from "@openkedai/core";

export function random(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Device = { id: string; outletId: string; seq: number; events: AnyEvent[] };

export type Log = {
  /** Each device's events, in the order it wrote them. */
  devices: AnyEvent[][];
  /** Every event, in the order written. */
  all: AnyEvent[];
};

const PIECES = ["p1", "p2", "p3", "p4"];
const MEASURED = ["p5", "p6"];

export function randomLog(
  seed: number,
  options: { orders?: number; devices?: number; stockEvents?: number } = {},
): Log {
  const rand = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T;
  const chance = (p: number) => rand() < p;
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
  const deviceCount = options.devices ?? int(2, 4);
  const devices: Device[] = Array.from({ length: deviceCount }, (_, n) => ({
    id: `dev-${n + 1}`,
    // The last of three or more devices is at another outlet.
    outletId: deviceCount >= 3 && n === deviceCount - 1 ? "kl2" : "kl1",
    seq: 0,
    events: [],
  }));
  const all: AnyEvent[] = [];
  let clock = 0;
  let orderNo = 0;

  function write<T extends EventType>(
    device: Device,
    type: T,
    payload: EventPayloads[T],
    orderId?: string,
  ): Event {
    clock += 1;
    device.seq += 1;
    const event = {
      id: `01K${String(clock).padStart(23, "0")}`,
      type,
      schemaVersion: 1,
      tenantId: "t1",
      outletId: device.outletId,
      deviceId: device.id,
      staffId: `staff-${device.id}`,
      ...(orderId !== undefined && { orderId }),
      deviceSeq: device.seq,
      occurredAt: new Date(Date.UTC(2026, 11, 1) + clock * 1000).toISOString(),
      payload,
    } as Event;
    device.events.push(event);
    all.push(event);
    return event;
  }

  const tax = { code: "SR6", kind: "standard" as const, rateBasisPoints: 600 };
  function item(lineId: string): EventPayloads["order.item_added"] {
    const measured = chance(0.3);
    const productId = measured ? pick(MEASURED) : pick(PIECES);
    const label = !measured && chance(0.1);
    return {
      lineId,
      productId,
      name: productId,
      unitPrice: sen(int(100, 2000)),
      quantity: measured ? int(1, 2500) : label ? 1 : int(1, 3),
      modifiers: [],
      tax,
      serviceCharge: false,
      ...(measured && { unit: "kg" as const }),
      ...(label && {
        scaleLabel: { code: "2000001004457", embedded: "price" as const, estimatedQuantity: 777 },
      }),
    };
  }
  const custom = (lineId: string): EventPayloads["order.item_added"] => ({
    ...item(lineId),
    productId: "custom",
    unit: undefined,
    scaleLabel: undefined,
    quantity: 1,
  });

  const eventsOf = (orderId: string) =>
    all.filter((event): event is OrderEvent => event.orderId === orderId);

  function sell(device: Device) {
    orderNo += 1;
    const orderId = `o${seed}-${orderNo}`;
    const same = devices.filter((other) => other.outletId === device.outletId);
    write(
      device,
      "order.opened",
      {
        channel: "dine_in",
        pricing: "exclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
      orderId,
    );
    const lineIds: string[] = [];
    for (let n = int(1, 4); n > 0; n--) {
      const lineId = `${orderId}-l${lineIds.length + 1}`;
      lineIds.push(lineId);
      // Now and then another device at the outlet adds a line (it may sync late).
      const by = chance(0.2) ? pick(same) : device;
      write(by, "order.item_added", chance(0.05) ? custom(lineId) : item(lineId), orderId);
    }
    if (chance(0.2)) {
      write(device, "order.item_changed", { lineId: pick(lineIds), quantity: int(1, 4) }, orderId);
    }
    if (chance(0.15)) {
      write(device, "order.item_voided", { lineId: pick(lineIds), reason: "Wrong" }, orderId);
    }
    if (chance(0.15)) move(device, orderId);
    const ending = rand();
    if (ending < 0.1) {
      write(device, "order.cancelled", { reason: "Left" }, orderId);
      return;
    }
    if (ending < 0.2) return;
    if (chance(0.15)) {
      write(
        device,
        "order.split_set",
        { split: { by: "equal", parts: [{ partId: "a" }, { partId: "b" }] } },
        orderId,
      );
      for (const partId of ["a", "b"]) {
        write(
          device,
          "order.part_closed",
          { partId, receiptNumber: `R-${orderId}-${partId}` },
          orderId,
        );
      }
    }
    // A line added on another device just before the close, which reaches the hub late.
    if (chance(0.15)) {
      const lineId = `${orderId}-late`;
      write(pick(same), "order.item_added", item(lineId), orderId);
    }
    write(device, "order.closed", { receiptNumber: `R-${orderId}` }, orderId);
    for (let n = int(0, 2); n > 0; n--) refund(pick(same), orderId, n);
  }

  function move(device: Device, orderId: string) {
    const order = replayOrder(eventsOf(orderId));
    const line = order?.lines.find((l) => !l.voided && !l.moved && !l.unit && l.quantity >= 2);
    if (!line) return;
    orderNo += 1;
    const toOrderId = `o${seed}-${orderNo}`;
    write(
      device,
      "order.opened",
      {
        channel: "takeaway",
        pricing: "exclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
      toOrderId,
    );
    const moveId = `mv-${toOrderId}`;
    write(
      device,
      "order.items_moved_out",
      { moveId, toOrderId, lines: [{ lineId: line.lineId, quantity: 1 }] },
      orderId,
    );
    write(
      device,
      "order.items_moved_in",
      {
        moveId,
        fromOrderId: orderId,
        lines: [
          {
            lineId: `${toOrderId}-l1`,
            productId: line.productId,
            name: line.name,
            unitPrice: line.unitPrice,
            quantity: 1,
            modifiers: [],
            tax,
            serviceCharge: false,
            fromLineId: line.lineId,
          },
        ],
      },
      toOrderId,
    );
    if (chance(0.7)) write(device, "order.closed", { receiptNumber: `R-${toOrderId}` }, toOrderId);
  }

  function refund(device: Device, orderId: string, n: number) {
    const order = replayOrder(eventsOf(orderId));
    if (!order) return;
    const left = [...refundableQuantities(order)].filter(([, quantity]) => quantity > 0);
    if (left.length === 0) return;
    const [lineId, quantity] = pick(left);
    const restock = rand();
    write(
      device,
      "order.refunded",
      {
        refundId: `r${n}-${clock}`,
        method: "cash",
        amount: sen(0),
        reason: "Returned",
        lines: [
          {
            lineId,
            quantity: int(1, quantity),
            net: sen(0),
            tax: sen(0),
            serviceCharge: sen(0),
            ...(restock < 0.33 ? { restock: false } : restock < 0.66 ? { restock: true } : {}),
          },
        ],
      },
      orderId,
    );
  }

  function stock(device: Device) {
    const products = [...PIECES, ...MEASURED].filter(() => chance(0.5));
    if (products.length === 0) return;
    const kind = rand();
    if (kind < 0.4) {
      write(device, "stock.received", {
        movementId: `m${clock}`,
        lines: products.map((productId) => ({ productId, quantity: int(1, 20) * 1000 })),
        ...(chance(0.5) && { supplier: "Borong", reference: `INV-${clock}` }),
      });
    } else if (kind < 0.7) {
      write(device, "stock.adjusted", {
        movementId: `m${clock}`,
        lines: products.map((productId) => ({
          productId,
          delta: (chance(0.5) ? 1 : -1) * int(1, 3000),
        })),
        reason: pick(["damaged", "found", "spoiled_in_transit"]),
      });
    } else {
      write(device, "stock.counted", {
        takeId: `take-${clock}`,
        lines: products.map((productId) => ({
          productId,
          counted: int(0, 30_000),
          expected: int(-5000, 30_000),
        })),
        source: "device",
      });
    }
  }

  const orders = options.orders ?? int(5, 25);
  const stockEvents = options.stockEvents ?? int(2, 8);
  let sold = 0;
  let stocked = 0;
  while (sold < orders || stocked < stockEvents) {
    const device = pick(devices);
    if (stocked < stockEvents && (sold >= orders || chance(stockEvents / (orders + stockEvents)))) {
      stock(device);
      stocked += 1;
    } else {
      sell(device);
      sold += 1;
    }
  }
  return { devices: devices.map((device) => device.events), all };
}

/**
 * One way the hub might receive the log: devices sync whenever they like, each sending its next
 * few events in its own order. Returns the arrival order, cut into the appends that happen.
 */
export function arrivals(log: Log, rand: () => number): AnyEvent[][] {
  const queues = log.devices.map((events) => [...events]);
  const chunks: AnyEvent[][] = [];
  while (queues.some((queue) => queue.length > 0)) {
    const open = queues.filter((queue) => queue.length > 0);
    const queue = open[Math.floor(rand() * open.length)] as AnyEvent[];
    chunks.push(queue.splice(0, 1 + Math.floor(rand() * 12)));
  }
  return chunks;
}

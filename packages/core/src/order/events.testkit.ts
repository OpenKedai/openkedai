/** Helpers for building order events in tests. */
import type { EventPayloads, OrderEvent, OrderEventType, OrderOpened } from "../events";
import { sen } from "../money";

export function ev<T extends OrderEventType>(
  id: string,
  type: T,
  payload: EventPayloads[T],
  overrides: Partial<OrderEvent> = {},
): OrderEvent {
  return {
    id,
    type,
    schemaVersion: 1,
    tenantId: "t1",
    outletId: "kl1",
    deviceId: "dev-1",
    staffId: "staff-1",
    orderId: "o1",
    deviceSeq: 1,
    occurredAt: "2026-10-27T12:00:00+08:00",
    payload,
    ...overrides,
  } as OrderEvent;
}

export function open(id: string, payload: Partial<OrderOpened> = {}): OrderEvent {
  return ev(id, "order.opened", {
    channel: "dine_in",
    pricing: "exclusive",
    serviceChargeBasisPoints: 1000,
    serviceChargeBase: "before_tax",
    ...payload,
  });
}

export function addItem(
  id: string,
  lineId: string,
  unitPrice: number,
  taxCode = "SR6",
): OrderEvent {
  return ev(id, "order.item_added", itemPayload(lineId, unitPrice, taxCode));
}

/** The payload of `addItem`, to build variations of it. */
export function itemPayload(
  lineId: string,
  unitPrice: number,
  taxCode = "SR6",
): EventPayloads["order.item_added"] {
  const rateBasisPoints = taxCode === "SR8" ? 800 : taxCode === "SR6" ? 600 : 0;
  return {
    lineId,
    productId: `product-${lineId}`,
    name: `Item ${lineId}`,
    unitPrice: sen(unitPrice),
    quantity: 1,
    modifiers: [],
    tax: { code: taxCode, kind: rateBasisPoints > 0 ? "standard" : "not_taxable", rateBasisPoints },
    serviceCharge: true,
  };
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * Events the hub writes itself from the back office (attendance corrections, ADR 0034; stock,
 * ADR 0040), under `BACK_OFFICE_DEVICE_ID`. One queue per shop keeps its `deviceSeq` serial.
 */
import type { AnyEvent } from "@openkedai/core";
import { type CreateEvent, createEventFactory } from "@openkedai/events";
import { serialQueue } from "../guest/context";
import { lastCursor } from "../hub/routes";
import { catchUpStockLater, type Tenant } from "../tenants";
import type { Office } from "./context";

/**
 * The device id back office events are written under. It has no row in the shop's devices
 * (nothing pairs as it, and reports show who did it, not where).
 */
export const BACK_OFFICE_DEVICE_ID = "back-office";

const serially = serialQueue();

/**
 * Builds events with `build` and stores them as the signed-in staff member, then tells plugins,
 * devices and the stock projection. Returns the events written.
 */
export function writeOfficeEvents(
  office: Pick<Office, "live" | "kernel" | "now">,
  tenant: Tenant,
  staffId: string,
  build: (create: CreateEvent, meta: { staffId: string }) => AnyEvent[] | Promise<AnyEvent[]>,
): Promise<AnyEvent[]> {
  return serially(tenant.id, async () => {
    let seq = await tenant.events.lastDeviceSeq(BACK_OFFICE_DEVICE_ID);
    const create = createEventFactory({
      tenantId: tenant.id,
      outletId: tenant.outletId,
      deviceId: BACK_OFFICE_DEVICE_ID,
      nextDeviceSeq: () => ++seq,
      now: office.now,
    });
    const events = await build(create, { staffId });
    if (events.length === 0) return events;
    await tenant.events.append(events);
    office.kernel.notify(tenant.id);
    office.live.broadcast(tenant.id, { type: "events", cursor: await lastCursor(tenant) });
    catchUpStockLater(tenant);
    return events;
  });
}

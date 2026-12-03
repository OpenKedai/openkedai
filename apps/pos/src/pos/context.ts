import type { CountryPack } from "@openkedai/core";
import {
  type Device,
  type EventStore,
  getDevice,
  getLocalSetting,
  getOutlet,
  type Outlet,
  type SqliteDatabase,
} from "@openkedai/db";
import { type CreateEvent, createEventFactory } from "@openkedai/events";
import { type DeviceStock, deviceStockFor } from "./stock-projection";

export const LOCAL_KEYS = {
  tenantId: "tenant_id",
  outletId: "outlet_id",
  deviceId: "device_id",
} as const;

/** Everything the POS logic needs: storage, the country rules and who/where this device is. */
export type PosContext = {
  db: SqliteDatabase;
  events: EventStore;
  pack: CountryPack;
  tenantId: string;
  outletId: string;
  deviceId: string;
  createEvent: CreateEvent;
  /** The stock projection (ADR 0040), caught up in the background after sales and syncs. */
  stock: DeviceStock;
  /** Clock, for tests. */
  now: () => Date;
};

/** Loads this device's context, or returns null on a fresh install (run setup first). */
export async function loadPosContext(
  db: SqliteDatabase,
  events: EventStore,
  pack: CountryPack,
  now: () => Date = () => new Date(),
): Promise<PosContext | null> {
  const [tenantId, outletId, deviceId] = await Promise.all([
    getLocalSetting(db, LOCAL_KEYS.tenantId),
    getLocalSetting(db, LOCAL_KEYS.outletId),
    getLocalSetting(db, LOCAL_KEYS.deviceId),
  ]);
  if (!tenantId || !outletId || !deviceId) return null;

  // Sequence numbers continue from the last event this device stored.
  let deviceSeq = await events.lastDeviceSeq(deviceId);
  const createEvent = createEventFactory({
    tenantId,
    outletId,
    deviceId,
    nextDeviceSeq: () => ++deviceSeq,
    now,
  });
  // One projection per database, shared by every context opened on it.
  const stock = deviceStockFor(db, events, now);
  return { db, events, pack, tenantId, outletId, deviceId, createEvent, stock, now };
}

export async function currentOutlet(ctx: PosContext): Promise<Outlet> {
  const outlet = await getOutlet(ctx.db, ctx.outletId);
  if (!outlet) throw new Error("This device's outlet is missing");
  return outlet;
}

export async function currentDevice(ctx: PosContext): Promise<Device> {
  const device = await getDevice(ctx.db, ctx.deviceId);
  if (!device) throw new Error("This device's record is missing");
  return device;
}

export const scopeOf = (ctx: PosContext) => ({ tenantId: ctx.tenantId, outletId: ctx.outletId });

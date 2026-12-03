import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sen } from "@openkedai/core";
import { createStockProjector } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { createEventFactory } from "@openkedai/events";
import Fastify from "fastify";
import type { Tenant, TenantSpace } from "../tenants";

/** A logger that prints nothing. */
export const quietLog = Fastify({ logger: false }).log;

/** A fresh temporary folder. */
export const tempDir = () => mkdtempSync(join(tmpdir(), "openkedai-plugins-"));

/** Tenants in memory, with plugin databases in `pluginRoot/<tenant>`. */
export async function memoryTenants(ids: readonly string[] = ["t1"], pluginRoot = tempDir()) {
  const tenants: Tenant[] = [];
  const closers: (() => void)[] = [];
  const add = async (id: string) => {
    const database = await openDatabase(":memory:");
    closers.push(database.close);
    const tenant: Tenant = {
      id,
      outletId: "kl1",
      db: database.db,
      events: database.events,
      stock: createStockProjector(database.db, database.events),
      pluginDir: pluginRoot,
    };
    tenants.push(tenant);
    return tenant;
  };
  for (const id of ids) await add(id);
  const space: TenantSpace = {
    list: async () => tenants,
    get: async (id) => tenants.find((tenant) => tenant.id === id),
    create: async (id) => tenants.find((tenant) => tenant.id === id) ?? add(id),
    close: async () => {
      for (const close of closers) close();
    },
  };
  return { space, tenants, pluginRoot };
}

/** Events for whole cash sales from one device, numbered from 1. */
export function saleMaker(tenantId = "t1", day = "2026-10-27") {
  let seq = 0;
  let clock = new Date(`${day}T02:00:00Z`).getTime();
  const create = createEventFactory({
    tenantId,
    outletId: "kl1",
    deviceId: "dev-1",
    nextDeviceSeq: () => ++seq,
    now: () => {
      clock += 1000;
      return new Date(clock);
    },
  });
  let orders = 0;
  return (amount = 1290) => {
    orders += 1;
    const orderId = `o${orders}`;
    const meta = { staffId: "staff-1", orderId };
    return [
      create(
        "order.opened",
        {
          channel: "takeaway",
          pricing: "inclusive",
          serviceChargeBasisPoints: 0,
          serviceChargeBase: "before_tax",
        },
        meta,
      ),
      create(
        "order.payment_recorded",
        { paymentId: `p${orders}`, method: "cash", amount: sen(amount), rounding: sen(0) },
        meta,
      ),
      create("order.closed", { receiptNumber: `KL1-T1-${String(orders).padStart(4, "0")}` }, meta),
    ];
  };
}

/** A minimal Standard Schema, as Zod or Valibot would provide. */
export function objectWith(key: string) {
  return {
    "~standard": {
      version: 1 as const,
      vendor: "test",
      validate: (value: unknown) =>
        typeof value === "object" && value !== null && key in value
          ? { value: value as Record<string, unknown> }
          : { issues: [{ message: `Expected ${key}`, path: [{ key }] }] },
    },
  };
}

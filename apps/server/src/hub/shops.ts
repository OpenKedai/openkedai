import { randomUUID } from "node:crypto";
import { getLocalSetting, schema, setLocalSetting } from "@openkedai/db";
import type { Tenant } from "../tenants";
import type { LiveHub } from "./live";

/** Where a shop's catalog revision is kept: it goes up on every catalog change. */
const REVISION_KEY = "hub.catalog_revision";

export async function catalogRevision(tenant: Tenant): Promise<number> {
  return Number((await getLocalSetting(tenant.db, REVISION_KEY)) ?? 0);
}

/** Marks the catalog changed and tells the shop's devices to fetch it. */
export async function bumpRevision(tenant: Tenant, live: LiveHub): Promise<number> {
  const revision = (await catalogRevision(tenant)) + 1;
  await setLocalSetting(tenant.db, REVISION_KEY, String(revision));
  live.broadcast(tenant.id, { type: "catalog", revision });
  return revision;
}

/**
 * Where a shop's log id is kept. Every backup copy of the database gets a new one, so a hub
 * restored from a backup answers with a log id its devices haven't seen, and they send their
 * events again and read the log from the start (ADR 0023).
 */
export const LOG_ID_KEY = "hub.log_id";

export async function logId(tenant: Tenant): Promise<string> {
  await tenant.db
    .insert(schema.localSettings)
    .values({ key: LOG_ID_KEY, value: randomUUID() })
    .onConflictDoNothing();
  return (await getLocalSetting(tenant.db, LOG_ID_KEY)) ?? "";
}

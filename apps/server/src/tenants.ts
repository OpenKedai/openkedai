import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  createStockProjector,
  type EventStore,
  type SqliteDatabase,
  type StockProjector,
  schema,
} from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import type Database from "better-sqlite3";

/** One shop on this server, with its own SQLite file (ADR 0012). */
export type Tenant = {
  id: string;
  /** The outlet a plugin's events are stamped with unless it names another. */
  outletId: string;
  db: SqliteDatabase;
  events: EventStore;
  /** The shop's stock levels and history, caught up from its events (ADR 0040). */
  stock: StockProjector;
  /** Folder for this tenant's plugin databases. */
  pluginDir: string;
};

/**
 * Catches the tenant's stock up in the background after events were stored: never fails or
 * slows the request that stored them. Pages that show stock catch up again before answering.
 */
export function catchUpStockLater(
  tenant: Pick<Tenant, "id" | "stock">,
  log?: { warn: (object: object, message: string) => void },
): void {
  tenant.stock.catchUp().catch((error: unknown) => {
    const details = { tenant: tenant.id, error: String(error) };
    if (log) log.warn(details, "Stock catch-up failed");
    else console.warn("Stock catch-up failed", details);
  });
}

/** Where the server finds its tenants. A hosted fork can provide its own. */
export interface TenantSpace {
  list(): Promise<Tenant[]>;
  get(id: string): Promise<Tenant | undefined>;
  /** Creates a tenant's database (or opens it if it exists). */
  create(id: string): Promise<Tenant>;
  close(): Promise<void>;
}

export const TENANT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Tenants as folders in the data folder: `<data>/tenants/<tenant id>/shop.sqlite`,
 * with plugin databases in `<data>/tenants/<tenant id>/plugins/`. `beforeMigrating` runs before
 * an update changes a shop's existing database (the server backs it up there).
 */
export function createFileTenantSpace(
  dataDir: string,
  options: {
    beforeMigrating?: (tenantId: string, sqlite: Database.Database) => Promise<void>;
  } = {},
): TenantSpace {
  const opened = new Map<string, { tenant: Tenant; close: () => void }>();
  const root = join(dataDir, "tenants");

  async function open(id: string): Promise<Tenant> {
    const existing = opened.get(id);
    if (existing) return existing.tenant;
    if (!TENANT_ID.test(id)) throw new Error(`Invalid tenant id "${id}"`);
    const dir = join(root, id);
    const pluginDir = join(dir, "plugins");
    mkdirSync(pluginDir, { recursive: true });
    const before = options.beforeMigrating;
    const database = await openDatabase(join(dir, "shop.sqlite"), {
      beforeMigrating: before && ((sqlite) => before(id, sqlite)),
    });
    const [outlet] = await database.db
      .select({ id: schema.outlets.id })
      .from(schema.outlets)
      .orderBy(schema.outlets.id)
      .limit(1);
    const tenant: Tenant = {
      id,
      // A tenant without an outlet yet stamps plugin events with its own id.
      outletId: outlet?.id ?? id,
      db: database.db,
      events: database.events,
      stock: createStockProjector(database.db, database.events),
      pluginDir,
    };
    opened.set(id, { tenant, close: database.close });
    return tenant;
  }

  const ids = () =>
    existsSync(root)
      ? readdirSync(root, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && TENANT_ID.test(entry.name))
          .filter((entry) => existsSync(join(root, entry.name, "shop.sqlite")))
          .map((entry) => entry.name)
          .sort()
      : [];

  return {
    async list() {
      return Promise.all(ids().map(open));
    },
    async get(id) {
      return ids().includes(id) ? open(id) : undefined;
    },
    create: open,
    async close() {
      for (const { close } of opened.values()) close();
      opened.clear();
    },
  };
}

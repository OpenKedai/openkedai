import type { PrinterConfig, PrintJob, PrintJobStore } from "@openkedai/printer";
import { and, asc, desc, eq, lt, ne } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { printers, printJobs } from "../schema";
import { newId, now, type Scope } from "./scope";

type DeviceScope = Scope & { deviceId: string };

export async function listPrinters(
  db: SqliteDatabase,
  scope: DeviceScope,
): Promise<PrinterConfig[]> {
  const rows = await db
    .select()
    .from(printers)
    .where(
      and(
        eq(printers.tenantId, scope.tenantId),
        eq(printers.outletId, scope.outletId),
        eq(printers.deviceId, scope.deviceId),
      ),
    )
    .orderBy(asc(printers.name));
  return rows.map(toConfig);
}

export async function getPrinter(
  db: SqliteDatabase,
  id: string,
): Promise<PrinterConfig | undefined> {
  const [row] = await db.select().from(printers).where(eq(printers.id, id)).limit(1);
  return row && toConfig(row);
}

export async function savePrinter(
  db: SqliteDatabase,
  scope: DeviceScope,
  input: Omit<PrinterConfig, "id"> & { id?: string },
): Promise<string> {
  const id = input.id ?? newId();
  const values = {
    name: input.name,
    connection: input.connection,
    profile: input.profile,
    roles: input.roles,
    enabled: input.enabled,
    updatedAt: now(),
  };
  await db
    .insert(printers)
    .values({ id, ...scope, ...values })
    .onConflictDoUpdate({ target: printers.id, set: values });
  return id;
}

export async function deletePrinter(db: SqliteDatabase, id: string): Promise<void> {
  await db.delete(printers).where(eq(printers.id, id));
}

function toConfig(row: typeof printers.$inferSelect): PrinterConfig {
  return {
    id: row.id,
    name: row.name,
    connection: row.connection,
    // Printers saved before M8 have no Chinese setting, and before ADR 0042 no barcode
    // setting: images work everywhere.
    profile: {
      ...row.profile,
      chinese: row.profile.chinese ?? "image",
      barcode: row.profile.barcode ?? "image",
    },
    roles: row.roles,
    enabled: row.enabled,
  };
}

/** A print queue store on this device's database. Finished jobs older than `keepDays` are removed. */
export function createPrintJobStore(
  db: SqliteDatabase,
  scope: Scope,
  keepDays = 7,
): PrintJobStore & { prune(): Promise<void> } {
  return {
    async add(job) {
      await db.insert(printJobs).values({ ...job, ...scope });
    },
    async update(id, changes) {
      await db.update(printJobs).set(changes).where(eq(printJobs.id, id));
    },
    async pending() {
      const rows = await db
        .select()
        .from(printJobs)
        .where(eq(printJobs.status, "pending"))
        .orderBy(asc(printJobs.createdAt), asc(printJobs.id));
      return rows.map(toJob);
    },
    async recent(limit) {
      const rows = await db
        .select()
        .from(printJobs)
        .orderBy(desc(printJobs.createdAt), desc(printJobs.id))
        .limit(limit);
      return rows.map(toJob);
    },
    async get(id) {
      const [row] = await db.select().from(printJobs).where(eq(printJobs.id, id)).limit(1);
      return row && toJob(row);
    },
    async prune() {
      const cutoff = new Date(Date.now() - keepDays * 86_400_000).toISOString();
      await db
        .delete(printJobs)
        .where(and(ne(printJobs.status, "pending"), lt(printJobs.createdAt, cutoff)));
    },
  };
}

function toJob(row: typeof printJobs.$inferSelect): PrintJob {
  const { tenantId: _, outletId: __, ...job } = row;
  return job;
}

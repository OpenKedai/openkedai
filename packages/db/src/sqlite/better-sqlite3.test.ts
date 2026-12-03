import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Event } from "@openkedai/core";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { describeEventStoreContract } from "../event-store/contract";
import { openDatabase } from "./better-sqlite3";

describeEventStoreContract("better-sqlite3", async () => {
  const { events, close } = await openDatabase(":memory:");
  return { store: events, close };
});

describe("better-sqlite3 database", () => {
  const dir = mkdtempSync(join(tmpdir(), "openkedai-db-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("rejects edits and deletes of stored events", async () => {
    const { db, close } = await openDatabase(":memory:");
    db.run(
      sql`INSERT INTO events (id, type, schema_version, tenant_id, outlet_id, device_id, staff_id, device_seq, occurred_at, payload)
          VALUES ('e1', 'shift.opened', 1, 't', 'o', 'd', 's', 1, '2026-10-27T12:00:00+08:00', '{}')`,
    );
    expect(failure(() => db.run(sql`UPDATE events SET staff_id = 'x'`))).toMatch(/append-only/);
    expect(failure(() => db.run(sql`DELETE FROM events`))).toMatch(/append-only/);
    close();
  });

  it("uses WAL, and keeps data and migrations across restarts", async () => {
    const path = join(dir, "tenant.sqlite");
    const first = await openDatabase(path);
    expect(first.db.get<{ journal_mode: string }>(sql`PRAGMA journal_mode`)).toEqual({
      journal_mode: "wal",
    });
    await first.events.append([
      {
        id: "01JBQ5Z8X9K3M4N5P6Q7R8S001",
        type: "shift.closed",
        schemaVersion: 1,
        tenantId: "t1",
        outletId: "kl1",
        deviceId: "dev-1",
        staffId: "staff-1",
        deviceSeq: 1,
        occurredAt: "2026-10-27T22:00:00+08:00",
        payload: { shiftId: "s1", countedCash: 0 },
      } as Event,
    ]);
    first.close();

    const second = await openDatabase(path);
    expect(await second.events.lastDeviceSeq("dev-1")).toBe(1);
    second.close();
  });

  it("refuses a database migrated by a newer version", async () => {
    const path = join(dir, "newer.sqlite");
    const first = await openDatabase(path);
    first.db.run(
      sql`INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('from-the-future', 99999999999999)`,
    );
    first.close();
    await expect(openDatabase(path)).rejects.toThrow(/newer version of OpenKedai/);
  });
});

/** The database's own error message (Drizzle wraps it as the error's cause). */
function failure(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return String((error as Error).cause ?? error);
  }
  return "did not fail";
}

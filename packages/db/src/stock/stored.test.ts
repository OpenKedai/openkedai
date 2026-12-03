/**
 * Logs stored by releases before stock (ADR 0030, ADR 0040): the orders
 * still replay as before (core's `replay-stored.test.ts`), and their sales move stock, refunds
 * going back on the shelf as no refund then said otherwise.
 */
import type { AnyEvent } from "@openkedai/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import mainLog from "../../../core/src/order/fixtures/stored-main-4e5f6d7.json";
import rc2Log from "../../../core/src/order/fixtures/stored-v0.1.0-rc.2.json";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import { createStockProjector } from "./projector";
import { readTables, referenceTables } from "./projector.testkit";

let open: OpenDatabase;
beforeEach(async () => {
  open = await openDatabase(":memory:");
});
afterEach(() => open.close());

describe.each([
  ["v0.1.0-rc.2", rc2Log],
  ["main at 4e5f6d7", mainLog],
])("a log stored by %s", (_, log) => {
  it("projects to core's rows", async () => {
    const events = log as unknown as AnyEvent[];
    await open.events.append(events);
    await createStockProjector(open.db, open.events, { batch: 13 }).catchUp();
    const tables = await readTables(open.db);
    expect(tables).toEqual(referenceTables(events));
    expect(tables.history.some((row) => row.kind === "sale")).toBe(true);
    expect(tables.history.some((row) => row.kind === "written_off")).toBe(false);
  });
});

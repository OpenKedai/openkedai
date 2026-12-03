/**
 * Lines sold by weight or length (ADR 0039) through the POS services this part keeps working:
 * moving a weighed line keeps its unit (money), and an items split counts it as one unit.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Order, orderBill, orderParts, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, newId } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { moveItems } from "./moves";
import { openOrder, record } from "./orders";
import { setUp } from "./setup";
import { itemsSplit, splitBill, startingAssignment } from "./split";

const dir = mkdtempSync(join(tmpdir(), "openkedai-measured-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let open: OpenDatabase;
let ctx: PosContext;
let staffId: string;
let file = 0;

beforeEach(async () => {
  open = await openDatabase(join(dir, `measured-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Kedai Ikan",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: null,
    sampleMenu: false,
  });
  ctx = (await loadPosContext(open.db, open.events, malaysia)) as PosContext;
  staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
});
afterEach(() => open.close());

/** W2: 0.850 kg ikan siakap at RM68.00/kg (with a tare and a label) and 2 teh tarik. */
async function w2(): Promise<Order> {
  const order = await openOrder(ctx, staffId, { channel: "dine_in", tableNumber: "4" });
  const tax = { code: "SR6", kind: "standard" as const, rateBasisPoints: 600 };
  await record(ctx, staffId, order.id, "order.item_added", {
    lineId: newId(),
    productId: "fish",
    name: "Ikan siakap",
    unitPrice: sen(6800),
    quantity: 850,
    unit: "kg",
    tare: 15,
    scaleLabel: { code: "2201234008505", embedded: "weight" },
    modifiers: [],
    tax,
    serviceCharge: true,
  });
  return record(ctx, staffId, order.id, "order.item_added", {
    lineId: newId(),
    productId: "teh",
    name: "Teh tarik",
    unitPrice: sen(320),
    quantity: 2,
    modifiers: [],
    tax,
    serviceCharge: true,
  });
}

describe("a weighed line on the POS", () => {
  it("keeps its unit, tare and label when moved to another order, and so its price", async () => {
    const from = await w2();
    expect(orderBill(from).total).toBe(7447);
    const to = await openOrder(ctx, staffId, { channel: "dine_in", tableNumber: "5" });
    const [fish] = from.lines;
    const moved = await moveItems(ctx, staffId, from.id, to.id, [
      { lineId: fish?.lineId ?? "", quantity: 850 },
    ]);
    expect(moved.to.lines[0]).toMatchObject({
      unit: "kg",
      quantity: 850,
      tare: 15,
      scaleLabel: { code: "2201234008505", embedded: "weight" },
    });
    // 5780 + 10% service charge 578 + SST 347: what the fish cost where it was.
    expect(orderBill(moved.to).total).toBe(6705);
    expect(orderBill(moved.from).itemsTotal).toBe(640);
  });

  it("is one unit in an items split: one entry to assign, and `of: 1` or shared", async () => {
    const order = await w2();
    const [fish, teh] = order.lines;
    const start = startingAssignment(order);
    // One entry for 850 g, not 850 entries.
    expect(start.get(fish?.lineId ?? "")).toEqual([0]);
    expect(start.get(teh?.lineId ?? "")).toEqual([0, 0]);

    const whole = itemsSplit(
      order,
      new Map([
        [fish?.lineId ?? "", [1]],
        [teh?.lineId ?? "", [0, 1]],
      ]),
      2,
    );
    expect(whole).toMatchObject({
      by: "items",
      parts: [
        { lines: [{ lineId: teh?.lineId, units: 1, of: 2 }] },
        {
          lines: [
            { lineId: fish?.lineId, units: 1, of: 1 },
            { lineId: teh?.lineId, units: 1, of: 2 },
          ],
        },
      ],
    });
    const split = await splitBill(ctx, staffId, order.id, whole);
    expect(orderParts(split).map((part) => part.total)).toEqual([371, 7076]);

    const shared = itemsSplit(
      order,
      new Map<string, number[] | "shared">([
        [fish?.lineId ?? "", "shared"],
        [teh?.lineId ?? "", [0, 1]],
      ]),
      2,
    );
    // WS1: the fish shared, one teh tarik each.
    const parts = orderParts(await splitBill(ctx, staffId, order.id, shared));
    expect(parts.map((part) => part.total)).toEqual([3724, 3723]);
  });
});

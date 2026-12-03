/**
 * Records a shop's event log with a checkout's own POS services (apps/pos/src/pos), for replay
 * tests that pin how stored events total (ADR 0039: events stored before weighed quantities must
 * replay to the same bills). One device, no hub: a set day of sales with modifiers, quantities,
 * line and bill discounts, service charge, the three kinds of split with part payments, moves,
 * voids, quantity changes and partial refunds, then random sales. Only uses services every
 * release since v0.1.0-rc.2 has, so it runs in an older checkout too:
 *
 *   cp scripts/compat/record-log.ts <old checkout>/scripts/compat/
 *   (cd <old checkout> && node_modules/.bin/tsx scripts/compat/record-log.ts /tmp/log.json)
 *
 * The output is a JSON array of every stored event, in log order. The logs replayed by
 * packages/core/src/order/replay-stored.test.ts were made this way.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AnyEvent, cashDue, type Order, orderBill, orderParts, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { loadPosContext, scopeOf } from "../../apps/pos/src/pos/context";
import { moveItems } from "../../apps/pos/src/pos/moves";
import {
  addItem,
  cashRoundingIncrement,
  changeItem,
  openOrder,
  pay,
  setBillDiscount,
  setLineDiscount,
  voidItem,
} from "../../apps/pos/src/pos/orders";
import { refundOrder } from "../../apps/pos/src/pos/refunds";
import { setUp } from "../../apps/pos/src/pos/setup";
import { openShift } from "../../apps/pos/src/pos/shifts";
import { amountSplit, equalSplit, itemsSplit, splitBill } from "../../apps/pos/src/pos/split";
import { random } from "../sim/device";

const out = process.argv[2];
if (!out) throw new Error("Usage: tsx scripts/compat/record-log.ts <out.json>");

const dir = mkdtempSync(join(tmpdir(), "openkedai-record-"));
const open = await openDatabase(join(dir, "device.sqlite"));
await setUp(open.db, malaysia, {
  outletName: "Kedai Rekod",
  ownerName: "Aminah",
  pin: "1234",
  taxRegistrationNumber: "W10-1808-32000123",
  sampleMenu: true,
});
const loaded = await loadPosContext(open.db, open.events, malaysia);
if (!loaded) throw new Error("setup failed");
const ctx = loaded;
const staff = await findStaffByPin(ctx.db, scopeOf(ctx), "1234");
if (!staff) throw new Error("no owner");
const by = staff.id;
const { products: all, modifierGroups } = await loadCatalog(ctx.db, scopeOf(ctx));
const products = all.filter((product) => product.price > 0);
const product = (n: number) => products[n % products.length] as (typeof products)[number];
const modifiersOf = (p: (typeof products)[number]) =>
  modifierGroups
    .filter((group) => p.modifierGroupIds.includes(group.id))
    .flatMap((group) => group.modifiers.filter((m) => m.price > 0).slice(0, 1));
await openShift(ctx, by, sen(20_000));

const increment = await cashRoundingIncrement(ctx);
async function payAll(order: Order, method: "cash" | "card" = "cash"): Promise<Order> {
  if (!order.split) {
    const total = orderBill(order).total;
    const result =
      method === "cash"
        ? await pay(ctx, by, order.id, { method, tendered: cashDue(total, { increment }).due })
        : await pay(ctx, by, order.id, { method, reference: "" });
    return result.order;
  }
  let current = order;
  for (const [index, part] of orderParts(order).entries()) {
    const tender =
      index % 2 === 0
        ? { method: "cash" as const, tendered: sen(part.balance + 1000) }
        : { method: "card" as const, reference: "" };
    current = (await pay(ctx, by, order.id, tender, part.partId)).order;
  }
  return current;
}
async function add(order: Order, n: number, quantity: number, withModifier = false) {
  const p = product(n);
  return addItem(ctx, by, order.id, {
    product: p,
    modifiers: withModifier ? modifiersOf(p) : [],
    quantity,
  });
}

// 1. Dine-in with service charge, modifiers and quantities.
let order = await openOrder(ctx, by, { channel: "dine_in", tableNumber: "3" });
order = await add(order, 0, 2, true);
order = await add(order, 3, 3, true);
order = await add(order, 5, 1);
await payAll(order);

// 2. Takeaway: a 10% line discount and an RM2 bill discount, paid by card.
order = await openOrder(ctx, by, { channel: "takeaway" });
order = await add(order, 1, 2);
order = await add(order, 4, 1, true);
order = await setLineDiscount(ctx, by, order.id, order.lines[0]?.lineId ?? "", {
  type: "percent",
  basisPoints: 1000,
});
order = await setBillDiscount(ctx, by, order.id, { type: "amount", amount: sen(200) });
await payAll(order, "card");

// 3. Dine-in split equally in three.
order = await openOrder(ctx, by, { channel: "dine_in", tableNumber: "5" });
order = await add(order, 2, 3);
order = await add(order, 6, 2, true);
order = await setBillDiscount(ctx, by, order.id, { type: "percent", basisPoints: 500 });
order = await splitBill(ctx, by, order.id, equalSplit(3));
await payAll(order);

// 4. Split by items, one line shared, one line's units across both parts.
order = await openOrder(ctx, by, { channel: "dine_in", tableNumber: "7" });
order = await add(order, 0, 3, true);
order = await add(order, 2, 1);
order = await add(order, 7, 2);
{
  const [a, b, c] = order.lines;
  const assignment = new Map<string, number[] | "shared">([
    [a?.lineId ?? "", [0, 1, 1]],
    [b?.lineId ?? "", "shared"],
    [c?.lineId ?? "", [1, 0]],
  ]);
  order = await splitBill(ctx, by, order.id, itemsSplit(order, assignment, 2));
}
await payAll(order);

// 5. Split by amounts.
order = await openOrder(ctx, by, { channel: "takeaway" });
order = await add(order, 3, 4);
order = await add(order, 8, 1);
order = await splitBill(
  ctx,
  by,
  order.id,
  amountSplit([sen(Math.floor(orderBill(order).total / 3))]),
);
await payAll(order);

// 6. Moving part of a line and a whole line to another table's order.
let from = await openOrder(ctx, by, { channel: "dine_in", tableNumber: "9" });
from = await add(from, 1, 3, true);
from = await add(from, 5, 2);
let to = await openOrder(ctx, by, { channel: "dine_in", tableNumber: "10" });
to = await add(to, 6, 1);
{
  const [a, b] = from.lines;
  const moved = await moveItems(ctx, by, from.id, to.id, [
    { lineId: a?.lineId ?? "", quantity: 2 },
    { lineId: b?.lineId ?? "", quantity: 2 },
  ]);
  await payAll(moved.from);
  await payAll(moved.to, "card");
}

// 7. A void and a quantity change, then refunds of part of the lines, in two goes.
order = await openOrder(ctx, by, { channel: "dine_in", tableNumber: "12" });
order = await add(order, 0, 2, true);
order = await add(order, 4, 1);
order = await add(order, 2, 5);
order = await voidItem(ctx, by, order.id, order.lines[1]?.lineId ?? "", "Wrong item");
order = await changeItem(ctx, by, order.id, { lineId: order.lines[2]?.lineId ?? "", quantity: 4 });
order = await setBillDiscount(ctx, by, order.id, { type: "amount", amount: sen(150) });
order = await payAll(order);
{
  const [a, , c] = order.lines;
  order = await refundOrder(ctx, by, order.id, {
    lines: [
      { lineId: a?.lineId ?? "", quantity: 1 },
      { lineId: c?.lineId ?? "", quantity: 1 },
    ],
    method: "cash",
    reason: "Spilt",
  });
  await refundOrder(ctx, by, order.id, {
    lines: [{ lineId: c?.lineId ?? "", quantity: 3 }],
    method: "card",
    reason: "Cold",
  });
}

// 8. Random sales, some discounted.
const rng = random(20261202);
for (let n = 0; n < 24; n++) {
  const channel = rng.pick(["dine_in", "takeaway"] as const);
  order = await openOrder(ctx, by, {
    channel,
    ...(channel === "dine_in" && { tableNumber: String(1 + Math.floor(rng.next() * 20)) }),
  });
  const lines = 1 + Math.floor(rng.next() * 4);
  for (let l = 0; l < lines; l++) {
    order = await add(
      order,
      Math.floor(rng.next() * 50),
      1 + Math.floor(rng.next() * 3),
      rng.next() < 0.4,
    );
  }
  if (rng.next() < 0.3) {
    order = await setLineDiscount(ctx, by, order.id, order.lines[0]?.lineId ?? "", {
      type: "percent",
      basisPoints: 1500,
    });
  }
  if (rng.next() < 0.2) {
    order = await setBillDiscount(ctx, by, order.id, { type: "amount", amount: sen(100) });
  }
  await payAll(order, rng.pick(["cash", "card"] as const));
}

const events: AnyEvent[] = [];
for (let cursor = 0; ; ) {
  const page = await ctx.events.since(cursor, 1000);
  if (page.events.length === 0) break;
  events.push(...page.events);
  cursor = page.cursor;
}
writeFileSync(out, `[\n${events.map((event) => JSON.stringify(event)).join(",\n")}\n]\n`);
open.close();
rmSync(dir, { recursive: true, force: true });
console.log(`${events.length} events written to ${out}`);

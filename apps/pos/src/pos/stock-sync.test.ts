import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import {
  createDevice,
  findStaffByPin,
  loadCatalog,
  newId,
  type Product,
  setLocalSetting,
  stockLevels,
} from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, describe, expect, it } from "vitest";
import { LOCAL_KEYS, loadPosContext, type PosContext, scopeOf } from "./context";
import { openOrderWithItem, pay } from "./orders";
import { RETAIL_OPENING } from "./retail-orders";
import { setUp } from "./setup";
import { openShift } from "./shifts";
import { receiveStock } from "./stock";
import { changeProduct } from "./stock.testkit";
import type { Shop } from "./till.testkit";

const dir = mkdtempSync(join(tmpdir(), "openkedai-stock-sync-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Till = { open: OpenDatabase; ctx: PosContext; staffId: string };

async function till(path: string): Promise<Till> {
  const open = await openDatabase(path);
  const ctx = await loadPosContext(open.db, open.events, malaysia);
  if (!ctx) throw new Error("not set up");
  const staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  await openShift(ctx, staffId, sen(10_000));
  return { open, ctx, staffId };
}

/** What a hub relays: every event one till has that the other hasn't. */
async function exchange(a: Till, b: Till) {
  const all = async (t: Till) => (await t.ctx.events.since(0, 100_000)).events;
  const [fromA, fromB] = await Promise.all([all(a), all(b)]);
  const ids = (events: { id: string }[]) => new Set(events.map((event) => event.id));
  const [inA, inB] = [ids(fromA), ids(fromB)];
  await b.ctx.events.append(fromA.filter((event) => !inB.has(event.id)));
  await a.ctx.events.append(fromB.filter((event) => !inA.has(event.id)));
}

async function sellOffline(t: Till, product: Product, quantity: number) {
  const order = await openOrderWithItem(t.ctx, t.staffId, RETAIL_OPENING, {
    product,
    modifiers: [],
    quantity,
  });
  await pay(t.ctx, t.staffId, order.id, { method: "cash", tendered: sen(100_000) });
}

describe("two tills selling the same item offline (ADR 0040)", () => {
  it("agree on its level once they have each other's sales", async () => {
    const first = join(dir, "counter.sqlite");
    const seed = await openDatabase(first);
    await setUp(seed.db, malaysia, {
      outletName: "Kedai",
      ownerName: "Aminah",
      pin: "1234",
      taxRegistrationNumber: null,
      sampleMenu: true,
      kind: "retail",
    });
    const seedCtx = (await loadPosContext(seed.db, seed.events, malaysia)) as PosContext;
    const water = (await loadCatalog(seed.db, scopeOf(seedCtx))).products.find(
      (p) => p.name === "Air Mineral 500ml",
    ) as Product;
    const shopLike = {
      ctx: seedCtx,
      catalog: () => loadCatalog(seed.db, scopeOf(seedCtx)),
    } as unknown as Shop;
    const tracked = await changeProduct(shopLike, water, { trackStock: true });
    seed.close();
    // The second till: the same shop and catalog, a device of its own (as pairing gives it).
    const second = join(dir, "phone.sqlite");
    copyFileSync(first, second);
    const copy = await openDatabase(second);
    const deviceId = newId();
    const ids = (await loadPosContext(copy.db, copy.events, malaysia)) as PosContext;
    await createDevice(copy.db, { ...scopeOf(ids), id: deviceId, code: "T2", name: "Phone" });
    await setLocalSetting(copy.db, LOCAL_KEYS.deviceId, deviceId);
    copy.close();

    const a = await till(first);
    const b = await till(second);
    await receiveStock(a.ctx, a.staffId, { lines: [{ productId: tracked.id, quantity: 10_000 }] });
    await exchange(a, b);
    // Offline: each sells from the same shelf without hearing of the other.
    await sellOffline(a, tracked, 3);
    await sellOffline(b, tracked, 4);
    await sellOffline(b, tracked, 1);
    const levelOf = async (t: Till) => {
      await t.ctx.stock.catchUp();
      return (await stockLevels(t.ctx.db, scopeOf(t.ctx))).get(tracked.id);
    };
    expect(await levelOf(a)).toBe(7000);
    expect(await levelOf(b)).toBe(5000);
    await exchange(a, b);
    expect(await levelOf(a)).toBe(2000);
    expect(await levelOf(b)).toBe(2000);
    a.open.close();
    b.open.close();
  });
});

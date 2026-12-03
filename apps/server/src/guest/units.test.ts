import { rmSync } from "node:fs";
import { join } from "node:path";
import { malaysia } from "@openkedai/country-my";
import { loadCatalog, seedSampleMenu } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { tempDir } from "../plugins/kernel.testkit";
import { RateLimiter } from "./limits";
import { cleanNote, guestMenuItems, priceRequest } from "./menu";
import { GuestTokens } from "./tokens";

describe("RateLimiter", () => {
  it("counts per key in windows and forgets old windows", () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, { now: () => now, maxKeys: 3 });
    expect([limiter.take("a"), limiter.take("a"), limiter.take("a")]).toEqual([true, true, false]);
    expect(limiter.exhausted("a")).toBe(true);
    expect(limiter.take("b")).toBe(true);
    now = 1000;
    expect(limiter.exhausted("a")).toBe(false);
    expect(limiter.take("a")).toBe(true);
  });

  it("holds a bounded number of keys, refusing new ones while full", () => {
    let now = 0;
    const limiter = new RateLimiter(5, 1000, { now: () => now, maxKeys: 2 });
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("b")).toBe(true);
    expect(limiter.take("c")).toBe(false);
    expect(limiter.size).toBe(2);
    now = 1001;
    expect(limiter.take("c")).toBe(true);
    expect(limiter.size).toBe(1);
  });
});

describe("guest notes", () => {
  it("removes printer control characters and direction overrides", () => {
    expect(cleanNote("no\u001b@ chilli\u0007")).toBe("no @ chilli");
    expect(cleanNote("\u001dV\u0000cut\u0085")).toBe("V cut");
    expect(cleanNote("abc‮dcba⁦x")).toBe("abc dcba x");
    expect(cleanNote("  line one\r\nline two\t ")).toBe("line one line two");
    expect(cleanNote("少辣 🌶️ kurang pedas")).toBe("少辣 🌶️ kurang pedas");
    expect([...cleanNote("😀".repeat(200))]).toHaveLength(140);
  });
});

describe("pricing a guest's request", () => {
  const catalog = async () => {
    const { db, close } = await openDatabase(":memory:");
    const scope = { tenantId: "t", outletId: "o" };
    await seedSampleMenu(db, scope);
    const loaded = await loadCatalog(db, scope);
    close();
    const product = (name: string) => loaded.products.find((p) => p.name === name)?.id ?? "";
    const modifier = (name: string) =>
      loaded.modifierGroups.flatMap((g) => g.modifiers).find((m) => m.name === name)?.id ?? "";
    return { loaded, product, modifier };
  };

  it("prices from the catalog and checks choices against each group's rules", async () => {
    const { loaded, product, modifier } = await catalog();
    const line = (name: string, modifiers: string[], quantity = 1) => ({
      productId: product(name),
      modifierIds: modifiers.map(modifier),
      quantity,
    });
    expect(
      priceRequest(loaded, { lines: [line("Teh Tarik", ["Ais", "Kurang manis"], 3)] }),
    ).toEqual({
      lines: [
        expect.objectContaining({ name: "Teh Tarik", unitPrice: 320, quantity: 3, amount: 1110 }),
      ],
      total: 1110,
    });
    // Hot or iced is required, and only one.
    expect(priceRequest(loaded, { lines: [line("Teh Tarik", [])] })).toEqual({
      problem: "server.guest.choices",
    });
    expect(priceRequest(loaded, { lines: [line("Teh Tarik", ["Ais", "Panas"])] })).toEqual({
      problem: "server.guest.choices",
    });
    // A modifier from another product's group, or twice the same.
    expect(priceRequest(loaded, { lines: [line("Nasi Lemak", ["Ais"])] })).toEqual({
      problem: "server.guest.choices",
    });
    const egg = modifier("Telur mata");
    expect(
      priceRequest(loaded, {
        lines: [{ productId: product("Nasi Lemak"), modifierIds: [egg, egg], quantity: 1 }],
      }),
    ).toEqual({ problem: "server.guest.choices" });
    expect(priceRequest(loaded, { lines: [{ ...line("Milo", ["Ais"]), productId: "x" }] })).toEqual(
      {
        problem: "server.guest.unavailable",
      },
    );
  });

  it("gives guests the menu without anything staff-only", async () => {
    const { loaded } = await catalog();
    const menu = guestMenuItems(loaded);
    expect(Object.keys(menu.products[0] ?? {}).sort()).toEqual([
      "categoryId",
      "id",
      "modifierGroupIds",
      "name",
      "price",
    ]);
    expect(menu.products).toHaveLength(9);
    expect(malaysia.currency.symbol).toBe("RM");
  });

  it("leaves products sold at an entered price off the menu, and refuses them (ADR 0038)", async () => {
    const { loaded, product } = await catalog();
    const milo = product("Milo");
    const priced = {
      ...loaded,
      products: loaded.products.map((p) => (p.id === milo ? { ...p, openPrice: true } : p)),
    };
    expect(guestMenuItems(priced).products.map((p) => p.id)).not.toContain(milo);
    const temperature = loaded.modifierGroups.find((g) => g.name === "Hot or iced");
    const ice = temperature?.modifiers.find((m) => m.name === "Ais")?.id ?? "";
    expect(
      priceRequest(priced, { lines: [{ productId: milo, modifierIds: [ice], quantity: 1 }] }),
    ).toEqual({
      problem: "server.guest.unavailable",
    });
  });

  it("leaves a parent with variants off the menu; its variants are items (ADR 0040)", async () => {
    const { loaded, product } = await catalog();
    const milo = product("Milo");
    const kopi = product("Teh Tarik");
    const grouped = {
      ...loaded,
      products: loaded.products.map((p) =>
        p.id === kopi ? { ...p, parentId: milo, variantLabel: "Teh" } : p,
      ),
    };
    const ids = guestMenuItems(grouped).products.map((p) => p.id);
    expect(ids).not.toContain(milo);
    expect(ids).toContain(kopi);
    expect(
      priceRequest(grouped, { lines: [{ productId: milo, modifierIds: [], quantity: 1 }] }),
    ).toEqual({
      problem: "server.guest.unavailable",
    });
  });
});

describe("GuestTokens", () => {
  it("shows a table's code again, replaces it, and starts afresh when the key is lost", () => {
    const dir = tempDir();
    const sqlite = new Database(join(dir, "hub.sqlite"));
    const keyPath = join(dir, "guest-codes.key");
    const tokens = new GuestTokens(sqlite, keyPath);
    const now = new Date();
    const first = tokens.tableToken("shop", "t5", now);
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(tokens.tableToken("shop", "t5", now)).toBe(first);
    expect(tokens.find(first)).toEqual({ tenantId: "shop", kind: "table", subjectId: "t5" });
    expect(tokens.tableToken("shop", "t6", now)).not.toBe(first);
    // Only hashes are stored.
    const stored = sqlite.prepare("SELECT token_hash FROM guest_tokens").all();
    expect(JSON.stringify(stored)).not.toContain(first);

    tokens.replaceTable("shop", "t5", now);
    expect(tokens.find(first)).toBeUndefined();
    const second = tokens.tableToken("shop", "t5", now);
    expect(second).not.toBe(first);

    // The key file is gone (a restore without it): the old code can't be shown, so it's replaced.
    rmSync(keyPath);
    const again = new GuestTokens(sqlite, keyPath);
    const third = again.tableToken("shop", "t5", now);
    expect(third).not.toBe(second);
    expect(again.find(second)).toBeUndefined();
    expect(again.find(third)?.subjectId).toBe("t5");

    // Sitting codes are random, replaced by a reprint and ended with the party.
    const slip = again.issueSitting("shop", "party-1", now);
    const reprint = again.issueSitting("shop", "party-1", now);
    expect(again.find(slip)).toBeUndefined();
    expect(again.find(reprint)).toEqual({
      tenantId: "shop",
      kind: "sitting",
      subjectId: "party-1",
    });
    again.endSitting("shop", "party-1", now);
    expect(again.find(reprint)).toBeUndefined();
    expect(again.find("short")).toBeUndefined();
    sqlite.close();
  });
});

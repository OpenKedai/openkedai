import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { describe, expect, it } from "vitest";
import type { SqliteDatabase } from "../event-store/drizzle";
import { runMigrations } from "../migrate";
import { categories, products } from "../schema";
import {
  applyCatalogRows,
  createOutlet,
  exportCatalogRows,
  saveCategory,
  saveModifierGroup,
  saveProduct,
} from "./index";
import { nextTurn, stepsOf, VALUES_PER_STATEMENT, VALUES_PER_STEP, writeInSteps } from "./pace";

const scope = { tenantId: "t1", outletId: "kl1" };

/** A database that notes how many values each write (INSERT, UPDATE, DELETE) binds. */
async function open() {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const bound: number[] = [];
  const db = drizzle(sqlite, {
    logger: {
      logQuery: (query, params) => {
        if (!query.startsWith("select")) bound.push(params.length);
      },
    },
  });
  await runMigrations(db, (script) => {
    sqlite.exec(script);
  });
  return { sqlite, db, bound };
}

/** A shop's catalog of `count` products with a SKU and a barcode each, as a hub sends it. */
async function bigCatalog(count: number) {
  const { db, sqlite } = await open();
  await createOutlet(db, { id: "kl1", tenantId: "t1", code: "KL1", name: "Kedai", country: "MY" });
  const categoryId = await saveCategory(db, scope, { name: "Rak 1" });
  for (let i = 0; i < count; i++) {
    await saveProduct(db, scope, {
      categoryId,
      name: `Biskut kelapa ${i + 1}`,
      price: 100 + i,
      taxCode: "NT",
      sku: `R-${i + 1}`,
      barcodes: [`0406${String(i).padStart(9, "0")}`],
    });
  }
  const rows = await exportCatalogRows(db, "t1");
  sqlite.close();
  return rows;
}

describe("a large catalog change, in steps (pace.ts)", () => {
  it("binds at most VALUES_PER_STATEMENT values a write and yields while it applies", async () => {
    const rows = await bigCatalog(2000);
    const device = await open();
    device.bound.length = 0;
    let turns = 0;
    let applying = true;
    const count = async () => {
      while (applying) {
        await nextTurn();
        turns += 1;
      }
    };
    const counting = count();
    const result = await applyCatalogRows(device.db, rows, "device");
    applying = false;
    await counting;

    expect(result).toEqual({
      applied:
        rows.organizations.length +
        rows.outlets.length +
        rows.categories.length +
        rows.products.length +
        rows.barcodes.length,
      stale: [],
    });
    expect(Math.max(...device.bound)).toBeLessThanOrEqual(VALUES_PER_STATEMENT);
    // Other work ran between the steps: about one turn a step (4,000 rows of about 20 values).
    expect(turns).toBeGreaterThan(20);
    const stored = device.sqlite.prepare("select count(*) as n from products").get() as {
      n: number;
    };
    expect(stored.n).toBe(2000);
    device.sqlite.close();
  });

  it("keeps the steps before a failed one and rolls the failed one back", async () => {
    const { db, sqlite } = await open();
    await createOutlet(db, {
      id: "kl1",
      tenantId: "t1",
      code: "KL1",
      name: "Kedai",
      country: "MY",
    });
    const row = (id: string) => ({
      id,
      ...scope,
      name: id,
      sortOrder: 0,
      version: 1,
      updatedAt: "2026-12-02T10:00:00.000Z",
    });
    const insert = (id: string) => ({
      values: VALUES_PER_STEP / 2,
      query: (tx: SqliteDatabase) => tx.insert(categories).values(row(id)),
    });
    const broken = {
      values: 1,
      query: (tx: SqliteDatabase) =>
        tx.insert(products).values({ ...row("p1"), categoryId: "nowhere" } as never),
    };
    // Steps: [a, b], [c, broken]: the second fails on its foreign key.
    await expect(
      writeInSteps(db, [insert("a"), insert("b"), insert("c"), broken]),
    ).rejects.toThrow();

    const names = sqlite.prepare("select id from categories order by id").all();
    expect(names).toEqual([{ id: "a" }, { id: "b" }]);
    sqlite.close();
  });

  it("groups writes by the values they bind, a bigger one alone", () => {
    const write = (values: number) => ({ values, query: () => ({ run: () => undefined }) });
    const steps = stepsOf([write(900), write(900), write(900), write(5000), write(10)]);
    expect(steps.map((step) => step.map((w) => w.values))).toEqual([
      [900, 900],
      [900],
      [5000],
      [10],
    ]);
    expect(stepsOf([])).toEqual([]);
  });

  it("never leaves a product without its options when a step fails and the apply runs again", async () => {
    // A hub's catalog: 40 products, each with four option groups (two steps or more).
    const hub = await open();
    await createOutlet(hub.db, {
      id: "kl1",
      tenantId: "t1",
      code: "KL1",
      name: "Kedai",
      country: "MY",
    });
    const sugar = await saveModifierGroup(hub.db, scope, {
      name: "Gula",
      modifiers: [{ name: "Kurang manis", price: 0 }],
    });
    const ice = await saveModifierGroup(hub.db, scope, {
      name: "Ais",
      modifiers: [{ name: "Ais", price: 50 }],
    });
    const size = await saveModifierGroup(hub.db, scope, {
      name: "Saiz",
      modifiers: [{ name: "Besar", price: 100 }],
    });
    const milk = await saveModifierGroup(hub.db, scope, {
      name: "Susu",
      modifiers: [{ name: "Susu pekat", price: 30 }],
    });
    const groups = [sugar, ice, size, milk];
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) {
      ids.push(
        await saveProduct(hub.db, scope, {
          categoryId: null,
          name: `Teh ${i + 1}`,
          price: 200 + i,
          taxCode: "NT",
          modifierGroupIds: groups,
        }),
      );
    }
    const first = await exportCatalogRows(hub.db, "t1");
    // Then every product changes (a price rise), so each is upserted with its links again.
    for (const [i, id] of ids.entries()) {
      await saveProduct(hub.db, scope, {
        id,
        categoryId: null,
        name: `Teh ${i + 1}`,
        price: 300 + i,
        taxCode: "NT",
        modifierGroupIds: groups,
      });
    }
    const second = await exportCatalogRows(hub.db, "t1");
    hub.sqlite.close();

    const linksOf = (sqlite: Database.Database) =>
      sqlite
        .prepare(
          "select product_id as id, count(*) as n from product_modifier_groups group by product_id",
        )
        .all() as { id: string; n: number }[];
    const failOn = (sqlite: Database.Database, productId: string) =>
      sqlite.exec(
        `create temp trigger fail before insert on product_modifier_groups when new.product_id = '${productId}' begin select raise(abort, 'interrupted'); end`,
      );

    // Whichever product's options the interruption hits, a second apply leaves every product
    // with all its groups: a new device's first catalog, then a change to every product.
    for (const victim of ids) {
      for (const stage of ["new", "changed"] as const) {
        const device = await open();
        if (stage === "changed") await applyCatalogRows(device.db, first, "device");
        failOn(device.sqlite, victim);
        await expect(
          applyCatalogRows(device.db, stage === "new" ? first : second, "device"),
        ).rejects.toThrow();
        device.sqlite.exec("drop trigger fail");
        await applyCatalogRows(device.db, stage === "new" ? first : second, "device");
        const links = linksOf(device.sqlite);
        expect(links.length, `${stage}, interrupted at ${victim}`).toBe(40);
        expect(links.every((link) => link.n === 4)).toBe(true);
        device.sqlite.close();
      }
    }
  });

  it("never writes an older row over one saved between two steps", async () => {
    // A hub has 300 products at version 1; a device pushes all 300 at version 2. While the
    // apply yields between steps, the back office saves the last product (also version 2).
    const rows = await bigCatalog(300);
    const hub = await open();
    await applyCatalogRows(hub.db, rows, "hub");
    const pushed = {
      ...rows,
      products: rows.products.map((row) => ({ ...row, version: row.version + 1, price: 999 })),
    };
    const last = rows.products.at(-1) as (typeof rows.products)[number];
    const applying = applyCatalogRows(hub.db, pushed, "hub");
    await nextTurn();
    await saveProduct(hub.db, scope, {
      id: last.id,
      categoryId: last.categoryId,
      name: "Saved in the back office",
      price: 123,
      taxCode: "NT",
    });
    await applying;
    const stored = hub.sqlite
      .prepare("select name, price, version from products where id = ?")
      .get(last.id) as { name: string; price: number; version: number };
    expect(stored).toEqual({ name: "Saved in the back office", price: 123, version: 2 });
    hub.sqlite.close();
  });
});

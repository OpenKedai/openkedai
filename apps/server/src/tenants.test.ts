import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createOutlet } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { describe, expect, it } from "vitest";
import { tempDir } from "./plugins/kernel.testkit";
import { createFileTenantSpace } from "./tenants";

describe("file tenant space", () => {
  it("opens each tenant folder that has a shop database", async () => {
    const data = tempDir();
    const shop = join(data, "tenants", "t1");
    mkdirSync(shop, { recursive: true });
    const seeded = await openDatabase(join(shop, "shop.sqlite"));
    await createOutlet(seeded.db, {
      id: "kl1",
      tenantId: "t1",
      code: "KL1",
      name: "Kedai Kopi",
      country: "MY",
    } as Parameters<typeof createOutlet>[1]);
    seeded.close();
    mkdirSync(join(data, "tenants", "empty"));
    mkdirSync(join(data, "tenants", "bad name"));

    const space = createFileTenantSpace(data);
    const tenants = await space.list();
    expect(tenants.map(({ id, outletId, pluginDir }) => ({ id, outletId, pluginDir }))).toEqual([
      { id: "t1", outletId: "kl1", pluginDir: join(shop, "plugins") },
    ]);
    expect(existsSync(join(shop, "plugins"))).toBe(true);
    expect(await space.list()).toEqual(tenants);

    // A tenant without an outlet yet stamps plugin events with its own id.
    const fresh = join(data, "tenants", "t2");
    mkdirSync(fresh);
    (await openDatabase(join(fresh, "shop.sqlite"))).close();
    expect((await space.list()).map((tenant) => [tenant.id, tenant.outletId])).toEqual([
      ["t1", "kl1"],
      ["t2", "t2"],
    ]);
    await space.close();
  });

  it("has no tenants before setup, and creates them on demand", async () => {
    const data = tempDir();
    const space = createFileTenantSpace(data);
    expect(await space.list()).toEqual([]);
    expect(await space.get("shop-a")).toBeUndefined();
    const created = await space.create("shop-a");
    expect(created).toMatchObject({ id: "shop-a", outletId: "shop-a" });
    expect(await space.get("shop-a")).toBe(created);
    expect((await space.list()).map((tenant) => tenant.id)).toEqual(["shop-a"]);
    await expect(space.create("../escape")).rejects.toThrow(/Invalid tenant id/);
    await space.close();
  });
});

import {
  createOutlet,
  exportCatalogRows,
  getLocalSetting,
  loadCatalog,
  saveCategory,
  saveProduct,
} from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { type HubApi, SyncEngine } from "./engine";
import { SYNC_KEYS } from "./engine-types";

const scope = { tenantId: "t1", outletId: "kl1" };

/** A hub with one product whose catalog download fails to apply once, as a busy device can. */
async function hubFailingOnce() {
  const hub = await openDatabase(":memory:");
  await createOutlet(hub.db, {
    id: "kl1",
    tenantId: "t1",
    code: "KL1",
    name: "Kedai",
    country: "MY",
  });
  const categoryId = await saveCategory(hub.db, scope, { name: "Rak 1" });
  await saveProduct(hub.db, scope, { categoryId, name: "Milo 1kg", price: 2590, taxCode: "NT" });
  const real = await exportCatalogRows(hub.db, "t1");
  hub.close();
  let failures = 1;
  const rows = {
    ...real,
    // The first apply stops before writing anything, like expo-sqlite's web "Sync operation
    // timeout" on its first statement: nothing changed here, so there is nothing to push either.
    get organizations() {
      if (failures > 0) {
        failures -= 1;
        throw new Error("Sync operation timeout");
      }
      return real.organizations;
    },
  };
  const api: HubApi = {
    pushEvents: async () => ({ inserted: 0, duplicates: 0, rejected: [], cursor: 0 }),
    pullEvents: async () => ({ events: [], cursor: 0, more: false }),
    catalog: async () => ({ revision: 2, rows }),
    pushCatalog: async () => ({ revision: 2, applied: 0, stale: [] }),
    extras: async () => ({ items: [] }) as never,
    live: () => ({ close: () => undefined }),
  };
  return api;
}

describe("the engine's catalog pull", () => {
  let stop: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await stop?.();
  });

  it("pulls the catalog again after applying it failed", async () => {
    const device = await openDatabase(":memory:");
    const errors: (string | undefined)[] = [];
    const engine = new SyncEngine({
      db: device.db,
      events: device.events,
      tenantId: "t1",
      deviceId: "d1",
      api: await hubFailingOnce(),
      backoff: () => 5,
      onStatus: (status) => errors.push(status.error),
    });
    stop = async () => {
      await engine.stop();
      device.close();
    };
    engine.start();
    for (let waited = 0; waited < 2000; waited += 10) {
      if ((await getLocalSetting(device.db, SYNC_KEYS.catalogRevision)) === "2") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await engine.settled();

    expect(errors).toContain("Sync operation timeout");
    expect(await getLocalSetting(device.db, SYNC_KEYS.catalogRevision)).toBe("2");
    const catalog = await loadCatalog(device.db, scope);
    expect(catalog.products.map((product) => product.name)).toEqual(["Milo 1kg"]);
  });
});

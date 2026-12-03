import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { schema } from "../index";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  applyCatalogRows,
  archive,
  createOutlet,
  EMPTY_CATALOG_ROWS,
  exportCatalogRows,
  loadStations,
  StationNameTakenError,
  saveStation,
} from "./index";

const scope = { tenantId: "t1", outletId: "kl1" };
let open: OpenDatabase;

beforeEach(async () => {
  open = await openDatabase(":memory:");
  await createOutlet(open.db, {
    id: "kl1",
    tenantId: "t1",
    code: "KL1",
    name: "Kedai",
    country: "MY",
  });
});
afterEach(() => open.close());

describe("kitchen stations", () => {
  it("saves stations with their categories and times, sorted, and hides archived ones", async () => {
    const bar = await saveStation(open.db, scope, {
      name: "Drinks",
      categoryIds: ["c-drinks", "c-drinks"],
      warnMinutes: 3,
      lateMinutes: 6,
      sortOrder: 2,
    });
    const grill = await saveStation(open.db, scope, {
      name: "Grill",
      categoryIds: ["c-mains"],
      sortOrder: 1,
    });
    const stations = await loadStations(open.db, scope);
    expect(stations.map((s) => [s.name, s.categoryIds, s.warnMinutes, s.lateMinutes])).toEqual([
      ["Grill", ["c-mains"], 10, 20],
      ["Drinks", ["c-drinks"], 3, 6],
    ]);

    await saveStation(open.db, scope, { id: grill, name: "Wok", categoryIds: [] });
    const renamed = (await loadStations(open.db, scope)).find((s) => s.id === grill);
    expect(renamed).toMatchObject({ name: "Wok", categoryIds: [], version: 2 });

    await archive(open.db, scope, schema.kitchenStations, [bar]);
    expect((await loadStations(open.db, scope)).map((s) => s.name)).toEqual(["Wok"]);
  });

  it("keeps names unique and the times in order", async () => {
    const id = await saveStation(open.db, scope, { name: "Grill", categoryIds: [] });
    await expect(
      saveStation(open.db, scope, { name: "grill", categoryIds: [] }),
    ).rejects.toBeInstanceOf(StationNameTakenError);
    await saveStation(open.db, scope, { id, name: "Grill", categoryIds: ["c1"] });
    for (const [warnMinutes, lateMinutes] of [
      [10, 10],
      [0, 5],
      [5, 241],
      [2.5, 5],
    ]) {
      await expect(
        saveStation(open.db, scope, { name: "X", categoryIds: [], warnMinutes, lateMinutes }),
      ).rejects.toThrow(RangeError);
    }
  });

  it("syncs stations like the rest of the catalog", async () => {
    await saveStation(open.db, scope, { name: "Grill", categoryIds: ["c1"] });
    const rows = await exportCatalogRows(open.db, "t1");
    expect(rows.stations).toHaveLength(1);
    const other = await openDatabase(":memory:");
    try {
      const result = await applyCatalogRows(
        other.db,
        { ...EMPTY_CATALOG_ROWS, outlets: rows.outlets, stations: rows.stations },
        "device",
      );
      expect(result.applied).toBe(2);
      const stations = await loadStations(other.db, scope);
      expect(stations.map((s) => [s.name, s.categoryIds])).toEqual([["Grill", ["c1"]]]);
    } finally {
      other.close();
    }
  });
});

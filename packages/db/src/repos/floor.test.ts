import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { schema } from "../index";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  applyCatalogRows,
  archive,
  createOutlet,
  EMPTY_CATALOG_ROWS,
  exportCatalogRows,
  loadFloor,
  saveArea,
  saveTable,
  TableNameTakenError,
  tablesInArea,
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

describe("floor plan", () => {
  it("saves areas and tables, sorted, and hides archived ones", async () => {
    const patio = await saveArea(open.db, scope, { name: "Patio", sortOrder: 2 });
    const indoor = await saveArea(open.db, scope, { name: "Indoor", sortOrder: 1 });
    await saveTable(open.db, scope, { areaId: indoor, name: "2", sortOrder: 2 });
    const one = await saveTable(open.db, scope, {
      areaId: indoor,
      name: "1",
      seats: 2,
      sortOrder: 1,
    });
    const p1 = await saveTable(open.db, scope, { areaId: patio, name: "P1" });
    await saveTable(open.db, scope, { areaId: null, name: "Bar" });

    const floor = await loadFloor(open.db, scope);
    expect(floor.areas.map((area) => area.name)).toEqual(["Indoor", "Patio"]);
    expect(floor.tables.map((table) => [table.name, table.seats])).toEqual([
      ["Bar", 4],
      ["P1", 4],
      ["1", 2],
      ["2", 4],
    ]);
    expect(await tablesInArea(open.db, scope, patio)).toBe(1);

    await archive(open.db, scope, schema.diningTables, [p1]);
    expect(await tablesInArea(open.db, scope, patio)).toBe(0);
    await archive(open.db, scope, schema.areas, [patio]);
    const after = await loadFloor(open.db, scope);
    expect(after.areas.map((area) => area.name)).toEqual(["Indoor"]);
    expect(after.tables.map((table) => table.name)).toEqual(["Bar", "1", "2"]);

    // Saving again renames and bumps the version.
    await saveTable(open.db, scope, {
      id: one,
      areaId: indoor,
      name: "1A",
      seats: 2,
      sortOrder: 1,
    });
    const renamed = (await loadFloor(open.db, scope)).tables.find((table) => table.id === one);
    expect(renamed).toMatchObject({ name: "1A", version: 2 });
  });

  it("keeps table names unique in an outlet, whatever the case", async () => {
    const id = await saveTable(open.db, scope, { areaId: null, name: "P1" });
    await expect(saveTable(open.db, scope, { areaId: null, name: "p1" })).rejects.toBeInstanceOf(
      TableNameTakenError,
    );
    // The same table keeps its own name, and an archived table frees it.
    await saveTable(open.db, scope, { id, areaId: null, name: "P1", seats: 6 });
    await archive(open.db, scope, schema.diningTables, [id]);
    await saveTable(open.db, scope, { areaId: null, name: "P1" });
    await expect(saveTable(open.db, scope, { areaId: null, name: "X", seats: 0 })).rejects.toThrow(
      RangeError,
    );
  });

  it("syncs areas and tables like the rest of the catalog", async () => {
    const area = await saveArea(open.db, scope, { name: "Indoor" });
    await saveTable(open.db, scope, { areaId: area, name: "1" });
    const rows = await exportCatalogRows(open.db, "t1");
    expect(rows.areas).toHaveLength(1);
    expect(rows.tables).toHaveLength(1);

    const other = await openDatabase(":memory:");
    try {
      const result = await applyCatalogRows(
        other.db,
        { ...EMPTY_CATALOG_ROWS, outlets: rows.outlets, areas: rows.areas, tables: rows.tables },
        "device",
      );
      expect(result.applied).toBe(3);
      const floor = await loadFloor(other.db, scope);
      expect(floor.tables.map((table) => [table.name, table.areaId])).toEqual([["1", area]]);
    } finally {
      other.close();
    }
  });
});

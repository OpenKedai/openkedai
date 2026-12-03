import { createHubClient } from "@openkedai/api-client";
import { loadFloor } from "@openkedai/db";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, eventually, newDevice, startHub } from "../hub/hub.testkit";
import { browser, wizard } from "./backoffice.testkit";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

/** A hub with a shop set up in the browser by its owner. */
async function shop() {
  const h = await startHub();
  hubs.push(h);
  const owner = browser(h.url);
  const setup = await owner.post("/api/setup", wizard());
  expect(setup.status).toBe(200);
  return { h, owner, shopId: setup.json.shop.id as string };
}

describe("back office floor plan", () => {
  it("adds, renames, lists and archives areas and tables", async () => {
    const { owner } = await shop();
    expect((await owner.get("/api/admin/floor")).json).toEqual({ areas: [], tables: [] });

    const indoor = (await owner.post("/api/admin/areas", { name: " Indoor ", sortOrder: 1 })).json
      .id as string;
    const patio = (await owner.post("/api/admin/areas", { name: "Patio", sortOrder: 2 })).json
      .id as string;
    const one = await owner.post("/api/admin/tables", { areaId: indoor, name: "1", seats: 2 });
    expect(one.status).toBe(200);
    await owner.post("/api/admin/tables", { areaId: patio, name: "P1" });
    await owner.post("/api/admin/tables", { areaId: null, name: "Bar", sortOrder: -1 });
    await owner.post("/api/admin/areas", { id: patio, name: "Garden", sortOrder: 2 });
    await owner.post("/api/admin/tables", {
      id: one.json.id,
      areaId: indoor,
      name: "1A",
      seats: 6,
    });

    const floor = (await owner.get("/api/admin/floor")).json;
    expect(floor.areas.map((area: { name: string }) => area.name)).toEqual(["Indoor", "Garden"]);
    expect(
      floor.tables.map((table: { name: string; seats: number; areaId: string | null }) => [
        table.name,
        table.seats,
        table.areaId,
      ]),
    ).toEqual([
      ["Bar", 4, null],
      ["1A", 6, indoor],
      ["P1", 4, patio],
    ]);

    // An area with tables stays until they are moved or deleted.
    const busy = await owner.delete(`/api/admin/areas/${patio}`);
    expect(busy.status).toBe(409);
    expect(busy.json.error).toMatch(/tables first/);
    const p1 = floor.tables.find((table: { name: string }) => table.name === "P1");
    expect((await owner.delete(`/api/admin/tables/${p1.id}`)).json).toEqual({
      id: p1.id,
      archived: true,
    });
    expect((await owner.delete(`/api/admin/areas/${patio}`)).status).toBe(200);
    const after = (await owner.get("/api/admin/floor")).json;
    expect(after.areas.map((area: { name: string }) => area.name)).toEqual(["Indoor"]);
    expect(after.tables.map((table: { name: string }) => table.name)).toEqual(["Bar", "1A"]);
  });

  it("refuses a second table with the same name, a missing area and bad seats", async () => {
    const { owner } = await shop();
    await owner.post("/api/admin/tables", { areaId: null, name: "5" });
    const taken = await owner.post("/api/admin/tables", { areaId: null, name: " 5 " });
    expect(taken.status).toBe(409);
    expect(taken.json.error).toBe("There is already a table called 5");
    expect((await owner.post("/api/admin/tables", { areaId: "nope", name: "6" })).status).toBe(400);
    expect(
      (await owner.post("/api/admin/tables", { areaId: null, name: "6", seats: 0 })).status,
    ).toBe(400);
    expect(
      (await owner.post("/api/admin/tables", { areaId: null, name: "x".repeat(21) })).status,
    ).toBe(400);
  });

  it("is for signed-in owners and managers only", async () => {
    const { h, owner } = await shop();
    const stranger = browser(h.url);
    expect((await stranger.get("/api/admin/floor")).status).toBe(401);
    expect((await stranger.post("/api/admin/areas", { name: "Indoor" })).status).toBe(401);
    expect((await owner.post("/api/admin/areas", { name: "Forged" }, false)).status).toBe(403);

    const added = await owner.post("/api/admin/staff", {
      name: "Mei",
      role: "manager",
      pin: "4321",
    });
    const mei = added.json.staff.find((member: { name: string }) => member.name === "Mei");
    await owner.put(`/api/admin/staff/${mei.id}/access`, {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    const manager = browser(h.url);
    await manager.post("/api/session", {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    expect((await manager.post("/api/admin/areas", { name: "Upstairs" })).status).toBe(200);
  });

  it("sends changes to the shop's devices at once", async () => {
    const { h, owner } = await shop();
    const device = await newDevice();
    devices.push(device);
    const pairing = await owner.post("/api/admin/pairing");
    const credentials = await createHubClient({ baseUrl: h.url }).pair({
      code: pairing.json.code,
      deviceName: "Waiter phone",
    });
    device.connect(h.url, credentials);
    await device.engine.settled();
    const scope = { tenantId: credentials.tenantId, outletId: credentials.outletId };
    const tables = async () => (await loadFloor(device.open.db, scope)).tables;

    const area = (await owner.post("/api/admin/areas", { name: "Indoor" })).json.id as string;
    const table = (await owner.post("/api/admin/tables", { areaId: area, name: "7" })).json
      .id as string;
    await eventually(async () => (await tables()).some((row) => row.name === "7"));

    await owner.delete(`/api/admin/tables/${table}`);
    await eventually(async () => (await tables()).length === 0);
  });
});

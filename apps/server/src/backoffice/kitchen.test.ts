import { createHubClient } from "@openkedai/api-client";
import { loadStations } from "@openkedai/db";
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

async function shop() {
  const h = await startHub();
  hubs.push(h);
  const owner = browser(h.url);
  const setup = await owner.post("/api/setup", wizard());
  expect(setup.status).toBe(200);
  const drinks = await owner.post("/api/admin/categories", { name: "Drinks" });
  return { h, owner, categoryIds: [drinks.json.id as string] };
}

describe("back office kitchen stations", () => {
  it("adds, changes, lists and archives stations", async () => {
    const { owner, categoryIds } = await shop();
    expect((await owner.get("/api/admin/stations")).json).toEqual({ stations: [] });
    const grill = await owner.post("/api/admin/stations", { name: " Grill ", categoryIds: [] });
    expect(grill.status).toBe(200);
    const bar = await owner.post("/api/admin/stations", {
      name: "Bar",
      categoryIds: categoryIds.slice(0, 1),
      warnMinutes: 3,
      lateMinutes: 6,
      clearWhenPaid: true,
      sortOrder: -1,
    });
    await owner.post("/api/admin/stations", { id: grill.json.id, name: "Wok", categoryIds: [] });
    const listed = (await owner.get("/api/admin/stations")).json.stations;
    type Listed = {
      name: string;
      warnMinutes: number;
      lateMinutes: number;
      clearWhenPaid: boolean;
    };
    expect(
      listed.map((s: Listed) => [s.name, s.warnMinutes, s.lateMinutes, s.clearWhenPaid]),
    ).toEqual([
      ["Bar", 3, 6, true],
      ["Wok", 10, 20, false],
    ]);
    expect((await owner.delete(`/api/admin/stations/${bar.json.id}`)).status).toBe(200);
    const after = (await owner.get("/api/admin/stations")).json.stations;
    expect(after.map((s: { name: string }) => s.name)).toEqual(["Wok"]);
  });

  it("refuses a taken name, an unknown category and times out of order", async () => {
    const { h, owner } = await shop();
    await owner.post("/api/admin/stations", { name: "Grill", categoryIds: [] });
    const taken = await owner.post("/api/admin/stations", { name: "grill", categoryIds: [] });
    expect(taken.status).toBe(409);
    expect(taken.json.error).toBe("There is already a station called grill");
    expect(
      (await owner.post("/api/admin/stations", { name: "X", categoryIds: ["nope"] })).status,
    ).toBe(400);
    expect(
      (
        await owner.post("/api/admin/stations", {
          name: "X",
          categoryIds: [],
          warnMinutes: 10,
          lateMinutes: 5,
        })
      ).status,
    ).toBe(400);
    const stranger = browser(h.url);
    expect((await stranger.get("/api/admin/stations")).status).toBe(401);
  });

  it("sends stations to the shop's devices, and a paired screen lists them", async () => {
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
    await owner.post("/api/admin/stations", { name: "Grill", categoryIds: [] });
    await eventually(async () => (await loadStations(device.open.db, scope)).length === 1);

    const client = createHubClient({ baseUrl: h.url, token: credentials.deviceToken });
    const feed = await client.kitchen();
    expect(feed.station).toBeNull();
    expect(feed.stations.map((s) => s.name)).toEqual(["Grill"]);
    expect(feed.tickets).toEqual([]);
    expect((await client.kitchen("nope")).station).toBeNull();
    const station = feed.stations[0]?.id as string;
    expect((await client.kitchen(station)).station?.name).toBe("Grill");
  });
});

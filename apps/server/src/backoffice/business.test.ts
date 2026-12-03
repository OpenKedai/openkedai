import { createHubClient } from "@openkedai/api-client";
import { getOutlet } from "@openkedai/db";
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
  expect((await owner.post("/api/setup", wizard())).status).toBe(200);
  await owner.patch("/api/admin/outlet", { phone: "03-1234 5678" });
  return { h, owner };
}

const profile = {
  legalName: " Kedai Kopi Aminah Sdn. Bhd.",
  tin: "c12345678900",
  idType: "BRN",
  idNumber: "202001234567",
  activityCode: "56302",
  activity: "Coffee shops",
  email: "",
  address: {
    lines: ["12 Jalan Bunga Raya", ""],
    city: "Kuala Lumpur",
    postcode: "50250",
    state: "14",
    country: "MYS",
  },
  taxTypes: {},
};

describe("back office business details for e-invoicing", () => {
  it("starts empty, refuses an incomplete profile, then saves a tidy one", async () => {
    const { owner } = await shop();
    expect((await owner.get("/api/admin/business")).json).toMatchObject({
      profile: null,
      problems: null,
      phone: "03-1234 5678",
    });
    const incomplete = await owner.put("/api/admin/business", { ...profile, tin: "" });
    expect(incomplete.status).toBe(400);
    expect(incomplete.json).toEqual({
      error: "Some business details are missing or not valid",
      problems: [{ field: "tin", problem: "required" }],
    });
    const saved = await owner.put("/api/admin/business", profile);
    expect(saved.status).toBe(200);
    expect(saved.json.profile).toMatchObject({
      legalName: "Kedai Kopi Aminah Sdn. Bhd.",
      tin: "C12345678900",
      address: { lines: ["12 Jalan Bunga Raya"] },
    });
    expect((await owner.get("/api/admin/business")).json.problems).toEqual([]);

    // A phone changed later in shop settings shows up as a problem here.
    await owner.patch("/api/admin/outlet", { phone: "" });
    expect((await owner.get("/api/admin/business")).json.problems).toEqual([
      { field: "phone", problem: "required" },
    ]);
  });

  it("is an owner's job, and checks the shape", async () => {
    const { h, owner } = await shop();
    expect((await browser(h.url).get("/api/admin/business")).status).toBe(401);
    expect((await owner.put("/api/admin/business", { ...profile, extra: 1 })).status).toBe(400);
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
    expect((await manager.get("/api/admin/business")).status).toBe(200);
    expect((await manager.put("/api/admin/business", profile)).status).toBe(403);
  });

  it("sends the profile to the shop's devices", async () => {
    const { h, owner } = await shop();
    const device = await newDevice();
    devices.push(device);
    const pairing = await owner.post("/api/admin/pairing");
    const credentials = await createHubClient({ baseUrl: h.url }).pair({
      code: pairing.json.code,
      deviceName: "Counter",
    });
    device.connect(h.url, credentials);
    await device.engine.settled();
    await owner.put("/api/admin/business", profile);
    await eventually(
      async () =>
        (await getOutlet(device.open.db, credentials.outletId))?.businessProfile?.tin ===
        "C12345678900",
    );
  });
});

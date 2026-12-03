import { createHubClient } from "@openkedai/api-client";
import { loadTenders } from "@openkedai/db";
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
  return { h, owner };
}

describe("back office payment types (M12)", () => {
  it("adds, changes, lists and archives payment types", async () => {
    const { owner } = await shop();
    expect((await owner.get("/api/admin/tenders")).json).toEqual({ tenders: [] });
    const card = await owner.post("/api/admin/tenders", {
      name: " Maybank card ",
      method: "card",
      reference: "required",
      last4: "optional",
    });
    expect(card.status).toBe(200);
    const qr = await owner.post("/api/admin/tenders", {
      name: "DuitNow (Maybank QR)",
      method: "qr",
      sortOrder: -1,
    });
    await owner.post("/api/admin/tenders", { id: card.json.id, name: "GHL card", method: "card" });
    const listed = (await owner.get("/api/admin/tenders")).json.tenders;
    expect(
      listed.map((t: { name: string; reference: string; last4: string }) => [
        t.name,
        t.reference,
        t.last4,
      ]),
    ).toEqual([
      ["DuitNow (Maybank QR)", "none", "none"],
      ["GHL card", "none", "none"],
    ]);
    expect((await owner.delete(`/api/admin/tenders/${qr.json.id}`)).status).toBe(200);
    const after = (await owner.get("/api/admin/tenders")).json.tenders;
    expect(after.map((t: { name: string }) => t.name)).toEqual(["GHL card"]);
  });

  it("refuses a taken name, a cash type and strangers", async () => {
    const { h, owner } = await shop();
    await owner.post("/api/admin/tenders", { name: "Maybank card", method: "card" });
    const taken = await owner.post("/api/admin/tenders", { name: "maybank card", method: "qr" });
    expect(taken.status).toBe(409);
    expect(taken.json.error).toBe("There is already a payment type called maybank card");
    expect((await owner.post("/api/admin/tenders", { name: "X", method: "cash" })).status).toBe(
      400,
    );
    expect((await browser(h.url).get("/api/admin/tenders")).status).toBe(401);
  });

  it("sends payment types to the shop's devices", async () => {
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
    const scope = { tenantId: credentials.tenantId, outletId: credentials.outletId };
    await owner.post("/api/admin/tenders", {
      name: "Maybank card",
      method: "card",
      last4: "required",
    });
    await eventually(async () => (await loadTenders(device.open.db, scope)).length === 1);
    expect((await loadTenders(device.open.db, scope))[0]).toMatchObject({ last4: "required" });
  });
});

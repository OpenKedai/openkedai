import { createHubClient } from "@openkedai/api-client";
import { getOrganization, getOutlet, saveBusinessProfile, schema } from "@openkedai/db";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, eventually, newDevice, startHub } from "../hub/hub.testkit";
import { builtInMyInvoisPlugin } from "../myinvois";
import { previousMonth } from "../myinvois/run";
import type { TenantSpace } from "../tenants";
import { browser, wizard } from "./backoffice.testkit";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

const profile = {
  legalName: "Kedai Kopi Aminah Sdn. Bhd.",
  tin: "C12345678900",
  idType: "BRN",
  idNumber: "202001234567",
  activityCode: "56302",
  activity: "Coffee shops",
  email: "",
  address: {
    lines: ["1 Jalan Ampang"],
    city: "Kuala Lumpur",
    postcode: "50450",
    state: "14",
    country: "MYS",
  },
  taxTypes: {},
};

/** A hub with a shop set up in the browser, with the built-in MyInvois plugin as servers run it. */
async function shop() {
  let hub: Hub | undefined;
  const tenants = { get: (id: string) => hub?.tenants.get(id) } as TenantSpace;
  const plugins = builtInMyInvoisPlugin(
    { myInvois: { enabled: true, environment: "sandbox" } },
    tenants,
  );
  hub = await startHub(undefined, 0, plugins);
  hubs.push(hub);
  const owner = browser(hub.url);
  expect((await owner.post("/api/setup", wizard())).status).toBe(200);
  await owner.patch("/api/admin/outlet", { phone: "03-1234 5678" });
  const [tenant] = await hub.tenants.list();
  if (!tenant) throw new Error("No shop");
  return { h: hub, owner, tenant };
}

describe("the shop's organization (ADR 0033)", () => {
  it("is made by the setup wizard and holds what the E-invoicing page saves", async () => {
    const { owner, tenant } = await shop();
    const outlet = await getOutlet(tenant.db, tenant.outletId);
    expect(outlet?.organizationId).toBe(tenant.id);
    expect(await getOrganization(tenant.db, tenant.id)).toMatchObject({ businessProfile: null });

    expect((await owner.put("/api/admin/business", profile)).status).toBe(200);
    expect(await getOrganization(tenant.db, tenant.id)).toMatchObject({
      businessProfile: profile,
      version: 2,
    });
    // The outlet's copy, for apps from before organizations.
    expect((await getOutlet(tenant.db, tenant.outletId))?.businessProfile).toEqual(profile);
    expect((await owner.get("/api/admin/business")).json.profile).toEqual(profile);
  });

  it("reaches the shop's devices", async () => {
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
        (await getOrganization(device.open.db, credentials.tenantId))?.businessProfile?.tin ===
        profile.tin,
    );
    expect((await getOutlet(device.open.db, credentials.outletId))?.organizationId).toBe(
      credentials.tenantId,
    );
  });

  it("moves to the hub with a shop from its device", async () => {
    const h = await startHub();
    hubs.push(h);
    const counter = await newDevice({ shop: { tenantId: "shop-a", outletId: "kl1" } });
    devices.push(counter);
    await saveBusinessProfile(counter.open.db, "kl1", profile);
    const credentials = await createHubClient({ baseUrl: h.url }).claim(
      await counter.claimRequest(),
    );
    counter.connect(h.url, credentials);
    await counter.engine.settled();
    const tenant = await h.tenants.get("shop-a");
    if (!tenant) throw new Error("No shop");
    expect(await getOrganization(tenant.db, "shop-a")).toMatchObject({ businessProfile: profile });
    expect((await getOutlet(tenant.db, "kl1"))?.organizationId).toBe("shop-a");
  });

  it("is where the MyInvois plugin finds the supplier", async () => {
    const { h, owner, tenant } = await shop();
    h.kernel.saveSettings(tenant.id, "myinvois", { client_id: "id", client_secret: "secret" });
    const month = previousMonth(new Date());
    expect((await owner.post("/api/ext/myinvois/send", { month })).json).toMatchObject({
      blocked: { reason: "profile" },
    });

    // Only the organization has it: the outlet's copy is for older apps, not for the plugin.
    await saveBusinessProfile(tenant.db, tenant.outletId, profile);
    await tenant.db.update(schema.outlets).set({ businessProfile: null });
    // No sales last month, so nothing goes to MyInvois, but the profile was found.
    expect((await owner.post("/api/ext/myinvois/send", { month })).json).toEqual({ sent: 0 });
  });
});

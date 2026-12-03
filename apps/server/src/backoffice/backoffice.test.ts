import { createHubClient } from "@openkedai/api-client";
import { schema } from "@openkedai/db";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, eventually, newDevice, SETUP_CODE, startHub } from "../hub/hub.testkit";
import { type Browser, browser, wizard } from "./backoffice.testkit";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

async function hub() {
  const started = await startHub();
  hubs.push(started);
  return started;
}

/** A hub with a shop set up in the browser by its owner. */
async function shopFromBrowser() {
  const h = await hub();
  const owner = browser(h.url);
  const setup = await owner.post("/api/setup", wizard());
  expect(setup.status).toBe(200);
  return { h, owner, shopId: setup.json.shop.id as string };
}

/** Pairs a fresh device with a code from the back office's pairing page. */
async function pairFromBrowser(h: Hub, office: Browser, name = "Counter") {
  const pairing = await office.post("/api/admin/pairing");
  expect(pairing.json.link).toMatch(/^openkedai:\/\/pair\?c=/);
  const device = await newDevice();
  devices.push(device);
  const credentials = await createHubClient({ baseUrl: h.url }).pair({
    code: pairing.json.code,
    deviceName: name,
  });
  device.connect(h.url, credentials);
  await device.engine.settled();
  return { device, credentials };
}

describe("back office", () => {
  it("sets up a shop in the browser with the setup code, then signs in and out", async () => {
    const h = await hub();
    const owner = browser(h.url);
    expect((await owner.get("/api/session")).status).toBe(401);
    expect((await owner.post("/api/setup/check", { setupCode: "WRONG-CODE" })).status).toBe(401);
    expect((await owner.post("/api/setup/check", { setupCode: SETUP_CODE })).status).toBe(204);

    const setup = await owner.post("/api/setup", wizard());
    expect(setup.status).toBe(200);
    expect(setup.json).toMatchObject({
      email: "aminah@example.my",
      shop: { name: "Kedai Kopi Aminah" },
      staff: { name: "Aminah", role: "owner" },
    });
    expect(owner.cookie).toMatch(/^openkedai_session=/);
    expect(h.registry.tenantIds()).toEqual([setup.json.shop.id]);

    const menu = await owner.get("/api/admin/menu");
    expect(menu.json.products.length).toBeGreaterThan(0);
    expect(menu.json.taxCodes.map((code: { code: string }) => code.code)).toContain("SR6");
    const outlet = await owner.get("/api/admin/outlet");
    expect(outlet.json.outlet).toMatchObject({
      taxRegistrationNumber: "W10-1808-31000001",
      serviceChargeBasisPoints: 1000,
      country: "MY",
    });

    expect((await owner.delete("/api/session")).status).toBe(204);
    expect((await owner.get("/api/session")).status).toBe(401);
    expect(
      (await owner.post("/api/session", { email: "aminah@example.my", password: "nope" })).status,
    ).toBe(401);
    const signIn = await owner.post("/api/session", {
      email: "AMINAH@example.my",
      password: "kopi-o-kosong",
    });
    expect(signIn.status).toBe(200);
    expect((await owner.get("/api/session")).json.shop.name).toBe("Kedai Kopi Aminah");
  });

  it("refuses changes without the API header, and guessing passwords", async () => {
    const { h, owner } = await shopFromBrowser();
    const forged = await owner.post("/api/admin/categories", { name: "Forged" }, false);
    expect(forged.status).toBe(403);

    const guesser = browser(h.url);
    for (let i = 0; i < 10; i++) {
      await guesser.post("/api/session", { email: "aminah@example.my", password: `guess-${i}` });
    }
    const locked = await guesser.post("/api/session", {
      email: "aminah@example.my",
      password: "kopi-o-kosong",
    });
    expect(locked.status).toBe(429);
  });

  it("adds a second shop to the same account and switches between them", async () => {
    const { h, owner, shopId } = await shopFromBrowser();
    const { email: _, password: __, ...signedInOwner } = wizard().owner;
    const second = await owner.post("/api/setup", {
      ...wizard({ name: "Kedai Dua" }),
      owner: signedInOwner,
      sampleMenu: false,
    });
    expect(second.status).toBe(200);
    expect(second.json.shop.name).toBe("Kedai Dua");
    expect(second.json.shops.map((shop: { name: string }) => shop.name).sort()).toEqual([
      "Kedai Dua",
      "Kedai Kopi Aminah",
    ]);
    expect((await owner.get("/api/admin/menu")).json.products).toEqual([]);
    const back = await owner.post("/api/session/shop", { shopId });
    expect(back.json.shop.name).toBe("Kedai Kopi Aminah");
    expect(h.registry.tenantIds()).toHaveLength(2);

    // Someone else can't take an email that has an account.
    const stranger = browser(h.url);
    expect((await stranger.post("/api/setup", wizard())).status).toBe(409);
  });

  it("sends menu, staff and settings changes to paired devices at once", async () => {
    const { h, owner } = await shopFromBrowser();
    const { device } = await pairFromBrowser(h, owner);
    const products = async () =>
      (await device.open.db.select({ name: schema.products.name }).from(schema.products)).map(
        (row) => row.name,
      );
    expect(await products()).toContain("Nasi Lemak");

    const category = await owner.post("/api/admin/categories", {
      name: "Noodles",
      color: "#F59E0B",
    });
    const group = await owner.post("/api/admin/modifier-groups", {
      name: "Size",
      minSelect: 1,
      maxSelect: 1,
      modifiers: [
        { name: "Regular", price: 0 },
        { name: "Large", price: 200 },
      ],
    });
    const product = await owner.post("/api/admin/products", {
      categoryId: category.json.id,
      name: "Mee goreng",
      price: 900,
      taxCode: "SR6",
      modifierGroupIds: [group.json.id],
    });
    expect(product.status).toBe(200);
    expect(
      (
        await owner.post("/api/admin/products", {
          categoryId: null,
          name: "X",
          price: 1,
          taxCode: "VAT",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await owner.post("/api/admin/products", {
          categoryId: null,
          name: "X",
          price: 1.5,
          taxCode: "SR6",
        })
      ).status,
    ).toBe(400);
    await eventually(async () => (await products()).includes("Mee goreng"));

    await owner.patch("/api/admin/outlet", {
      receiptFooter: "Terima kasih!",
      serviceChargeBasisPoints: 500,
    });
    const staff = await owner.post("/api/admin/staff", {
      name: "Ali",
      role: "cashier",
      pin: "5678",
    });
    expect(staff.json.staff.map((member: { name: string }) => member.name)).toEqual(
      ["Aminah", "Ali"].sort(),
    );
    await eventually(async () => {
      const [outlet] = await device.open.db.select().from(schema.outlets);
      const names = await device.open.db.select({ name: schema.staff.name }).from(schema.staff);
      return outlet?.receiptFooter === "Terima kasih!" && names.some((row) => row.name === "Ali");
    });

    await owner.delete(`/api/admin/products/${product.json.id}`);
    await eventually(async () => {
      const rows = await device.open.db.select().from(schema.products);
      return rows.find((row) => row.name === "Mee goreng")?.archivedAt !== null;
    });
  });

  it("keeps staff rules: owners only by owners, always one owner, no demoting yourself", async () => {
    const { h, owner } = await shopFromBrowser();
    const me = (await owner.get("/api/admin/staff")).json.me as string;
    expect((await owner.patch(`/api/admin/staff/${me}`, { role: "manager" })).status).toBe(400);
    expect(
      (await owner.post("/api/admin/staff", { name: "Dup", role: "cashier", pin: "1234" })).status,
    ).toBe(409);

    const added = await owner.post("/api/admin/staff", {
      name: "Mei",
      role: "manager",
      pin: "4321",
    });
    const mei = added.json.staff.find((member: { name: string }) => member.name === "Mei");
    const access = await owner.put(`/api/admin/staff/${mei.id}/access`, {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    expect(access.json.staff.find((member: { id: string }) => member.id === mei.id).email).toBe(
      "mei@example.my",
    );

    const manager = browser(h.url);
    const signIn = await manager.post("/api/session", {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    expect(signIn.json.staff.role).toBe("manager");
    expect(
      (await manager.post("/api/admin/staff", { name: "Boss", role: "owner", pin: "9999" })).status,
    ).toBe(403);
    expect((await manager.patch(`/api/admin/staff/${me}`, { name: "Not me" })).status).toBe(403);
    expect(
      (
        await manager.put(`/api/admin/staff/${me}/access`, {
          email: "x@example.my",
          password: "12345678",
        })
      ).status,
    ).toBe(403);
    expect(
      (await manager.post("/api/admin/staff", { name: "Siti", role: "cashier", pin: "2468" }))
        .status,
    ).toBe(200);

    // Made a cashier: the back office closes for Mei at once.
    await owner.patch(`/api/admin/staff/${mei.id}`, { role: "cashier" });
    expect((await manager.get("/api/admin/staff")).status).toBe(401);
  });

  it("renames and removes devices: a removed device stops and says why, and can pair again", async () => {
    const { h, owner } = await shopFromBrowser();
    const { device, credentials } = await pairFromBrowser(h, owner, "Waiter phone");
    const list = await owner.get("/api/admin/devices");
    expect(list.json.devices).toMatchObject([
      { id: credentials.deviceId, code: "T1", name: "Waiter phone", removedAt: null },
    ]);
    expect(list.json.devices[0].lastSeenAt).not.toBeNull();

    await owner.patch(`/api/admin/devices/${credentials.deviceId}`, { name: "Phone 1" });
    await eventually(async () => {
      const rows = await device.open.db.select().from(schema.devices);
      return rows.some((row) => row.name === "Phone 1");
    });

    const removed = await owner.post(`/api/admin/devices/${credentials.deviceId}/remove`);
    expect(removed.json.devices[0].removedAt).not.toBeNull();
    // The live connection tells the device, which stops with a reason without selling first.
    await eventually(() => device.engine.status().stoppedBy === "unauthorized");
    expect(device.engine.status().error).toBe("This device was removed from the hub");
    await device.sell("after-removal");
    expect(await device.engine.pendingCount()).toBe(3);

    // A new code brings it back with its own id, and its waiting sales go up.
    const pairing = await owner.post("/api/admin/pairing");
    const again = await createHubClient({ baseUrl: h.url }).rejoin({
      code: pairing.json.code,
      deviceId: credentials.deviceId,
    });
    expect(again).toMatchObject({ deviceId: credentials.deviceId, deviceCode: "T1" });
    await device.engine.stop();
    device.connect(h.url, again);
    await eventually(async () => (await device.engine.pendingCount()) === 0);
    const after = await owner.get("/api/admin/devices");
    expect(after.json.devices[0].removedAt).toBeNull();
    expect((await owner.post("/api/admin/devices/nope/remove")).status).toBe(404);
  });

  it("gives a shop moved from a POS device a sign-in code for its owner", async () => {
    const h = await hub();
    const shop = { tenantId: "shop-a", outletId: "kl1" };
    const counter = await newDevice({ shop });
    devices.push(counter);
    const credentials = await createHubClient({ baseUrl: h.url }).claim(
      await counter.claimRequest(),
    );
    const [aminah] = await counter.open.db.select().from(schema.staff);
    const pos = createHubClient({ baseUrl: h.url, token: credentials.deviceToken });

    const code = await pos.createSignInCode(aminah?.id as string);
    expect(code.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const owner = browser(h.url);
    const redeemed = await owner.post("/api/account/redeem", {
      code: code.code,
      email: "aminah@example.my",
      password: "nasi-lemak-sedap",
    });
    expect(redeemed.json).toMatchObject({
      shop: { id: "shop-a", name: "Kedai" },
      staff: { role: "owner" },
    });
    expect(
      (await owner.post("/api/account/redeem", { code: code.code, password: "whatever1" })).status,
    ).toBe(401);

    // Forgot the password: a new code resets it, and old sessions end.
    const reset = await pos.createSignInCode(aminah?.id as string);
    const other = browser(h.url);
    expect(
      (await other.post("/api/account/redeem", { code: reset.code, password: "new-password" }))
        .status,
    ).toBe(200);
    expect((await owner.get("/api/session")).status).toBe(401);
    expect(
      (await owner.post("/api/session", { email: "aminah@example.my", password: "new-password" }))
        .status,
    ).toBe(200);

    // Cashiers can't use the back office.
    const cashier = await owner.post("/api/admin/staff", {
      name: "Ali",
      role: "cashier",
      pin: "5678",
    });
    const ali = cashier.json.staff.find((member: { name: string }) => member.name === "Ali");
    await expect(pos.createSignInCode(ali.id)).rejects.toThrow(/owners and managers/);
  });

  it("reports sales, shifts and exports CSV from the shop's events", async () => {
    const { h, owner } = await shopFromBrowser();
    const { device } = await pairFromBrowser(h, owner);
    await device.sell("o1", 1290);
    await device.sell("o2", 500);
    await eventually(async () => (await device.engine.pendingCount()) === 0);
    const today = new Date();
    const date = (await device.open.events.forOrder("o1"))[0]?.occurredAt.slice(0, 10) as string;
    expect(date).toBeTruthy();

    const sales = await owner.get(`/api/admin/reports/sales?from=${date}&to=${date}`);
    expect(sales.json.report.sales.orders).toBe(2);
    expect(sales.json.report.collected).toBe(1790);
    expect(sales.json.report.tenders).toEqual([{ method: "cash", count: 2, amount: 1790 }]);
    expect((await owner.get("/api/admin/reports/sales?from=2026-01-02&to=2026-01-01")).status).toBe(
      400,
    );
    expect((await owner.get("/api/admin/reports/sales?from=2020-01-01&to=2026-01-01")).status).toBe(
      400,
    );

    const csv = await owner.get(`/api/admin/export/payments.csv?from=${date}&to=${date}`);
    expect(csv.headers.get("content-type")).toMatch(/text\/csv/);
    expect(csv.headers.get("content-disposition")).toContain(
      `openkedai-payments-${date}-to-${date}.csv`,
    );
    const lines = csv.text.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(
      "type,at,receipt_number,method,tender_or_reason,amount,rounding,tendered,change,reference,staff",
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(",cash,,12.90,0.00,");
    expect((await owner.get(`/api/admin/export/secrets.csv?from=${date}&to=${date}`)).status).toBe(
      404,
    );
    expect((await owner.get("/api/admin/reports/shifts")).json.shifts).toEqual([]);
    expect(today).toBeTruthy();

    // Signed out, nothing.
    expect(
      (await browser(h.url).get(`/api/admin/reports/sales?from=${date}&to=${date}`)).status,
    ).toBe(401);
  });

  it("opens owner plugin routes to a signed-in owner or manager", async () => {
    const { h, owner } = await shopFromBrowser();
    expect((await owner.get("/api/plugins")).status).toBe(200);
    expect((await browser(h.url).get("/api/plugins")).status).toBe(401);
  });
});

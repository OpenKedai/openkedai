import { randomBytes } from "node:crypto";
import { GUEST_LIMITS } from "@openkedai/sync";
import { afterEach, describe, expect, it } from "vitest";
import { browser, wizard } from "../backoffice/backoffice.testkit";
import { phone, qrShop } from "./guest.testkit";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const forged = () => `https://kedai.example.my/guest/#${randomBytes(16).toString("base64url")}`;

describe("QR ordering codes (M13)", () => {
  it("refuses old, replaced, forged and malformed codes with the same answer", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn();
    const first = await shop.tableUrl();
    expect((await phone(shop.hub.url, first).menu()).status).toBe(200);

    // Replacing a table's code: the old one stops, the new one works.
    await shop.owner.post(`/api/admin/guest/tables/${shop.table}/replace`);
    const second = await shop.tableUrl();
    expect(second).not.toBe(first);
    expect((await phone(shop.hub.url, second).menu()).status).toBe(200);

    // Showing the QR again gives the same code.
    expect(await shop.tableUrl()).toBe(second);

    // Replacing them all.
    await shop.owner.post("/api/admin/guest/replace-all");
    const third = await shop.tableUrl();
    expect((await phone(shop.hub.url, third).menu()).status).toBe(200);

    const refused = await Promise.all(
      [first, second, forged(), "https://kedai.example.my/guest/#not-a-code", "#"].map((url) =>
        phone(shop.hub.url, url).menu(),
      ),
    );
    for (const answer of refused) {
      expect(answer.status).toBe(404);
      expect(answer.text).toBe(refused[0]?.text);
    }
    expect(refused[0]?.json.error).toBe("This QR code doesn't work. Please ask our staff.");
    // Sending and reading the table are refused alike.
    expect((await phone(shop.hub.url, first).send({ lines: [] })).text).toBe(refused[0]?.text);
    expect((await phone(shop.hub.url, first).table()).text).toBe(refused[0]?.text);
  });

  it("keeps the shops on one hub apart", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn();
    // A second shop on the same hub, with its own table 5.
    const other = browser(shop.hub.url);
    expect(
      (await other.post("/api/setup", wizard({ email: "siti@example.my", name: "Kedai Siti" })))
        .status,
    ).toBe(200);
    const table = (await other.post("/api/admin/tables", { areaId: null, name: "5" })).json.id;
    const view = (await other.post("/api/admin/guest", { enabled: true })).json;
    const url = view.tables.find((row: { id: string }) => row.id === table).url;
    expect((await phone(shop.hub.url, url).menu()).json.shopName).toBe("Kedai Siti");
    expect((await phone(shop.hub.url, await shop.tableUrl()).menu()).json.shopName).toBe(
      "Kedai Kopi Aminah",
    );
    // Replacing one shop's codes leaves the other's alone.
    await other.post("/api/admin/guest/replace-all");
    expect((await phone(shop.hub.url, url).menu()).status).toBe(404);
    expect((await phone(shop.hub.url, await shop.tableUrl()).menu()).status).toBe(200);
  });

  it("answers a valid code with 'off' while the shop has QR ordering off", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn();
    const url = await shop.tableUrl();
    // Switching it needs the back office's header, as every change does (ADR 0020).
    expect((await shop.owner.post("/api/admin/guest", { enabled: false })).status).toBe(200);
    const off = await phone(shop.hub.url, url).menu();
    expect(off.status).toBe(403);
    expect(off.json.error).toBe(
      "Ordering by QR code is off at the moment. Please order with our staff.",
    );
    expect((await shop.owner.post("/api/admin/guest", { enabled: true }, false)).status).toBe(403);
  });
});

describe("QR ordering limits (M13)", () => {
  it("limits sends per address and per table, and caps waiting requests", async () => {
    let now = Date.now();
    const shop = await qrShop(cleanup, { clock: () => now, trustProxy: true });
    // A second table, to send from one address to several.
    await shop.owner.post("/api/admin/tables", { areaId: null, name: "6" });
    const { tables } = await shop.switchOn();
    const urlOf = (name: string) =>
      (tables.find((row) => row.name === name) as { url: string }).url;
    const at = (table: string, address: string) =>
      phone(shop.hub.url, urlOf(table), { "x-forwarded-for": address });
    const line = { productId: shop.product("Roti Canai").id, modifierIds: [], quantity: 1 };

    // Three may wait at a table; the fourth must wait for staff.
    const sent = [];
    for (let i = 0; i < GUEST_LIMITS.waitingPerTable; i++) {
      const answer = await at("5", "203.0.113.1").send({ lines: [line] });
      expect(answer.status).toBe(200);
      sent.push(answer.json.id as string);
    }
    const full = await at("5", "203.0.113.1").send({ lines: [line] });
    expect(full.status).toBe(429);
    expect(full.json.error).toMatch(/already has orders waiting/);
    for (const id of sent) await shop.pos.rejectGuestRequest(id, shop.staffId);

    const from = async (table: string, address: string) => {
      const answer = await at(table, address).send({ lines: [line] });
      if (answer.status === 200) await shop.pos.rejectGuestRequest(answer.json.id, shop.staffId);
      return answer.status;
    };
    // Ten sends per table in ten minutes, from any address (the refused one counted too).
    const table5 = [];
    for (let i = 0; i < 7; i++) table5.push(await from("5", i % 2 ? "203.0.113.1" : "203.0.113.2"));
    expect(table5).toEqual([200, 200, 200, 200, 200, 200, 429]);

    // Thirty per address, across tables: guests on one Wi-Fi share an address.
    const table6 = [];
    for (let i = 0; i < 21; i++) table6.push(await from("6", "203.0.113.1"));
    // 203.0.113.1 has sent 4 + 3 to table 5: table 6 takes 10, then its own limit refuses.
    expect(table6.filter((status) => status === 200)).toHaveLength(10);

    // Ten minutes later, both start again.
    now += 10 * 60_000 + 1;
    expect(await from("5", "203.0.113.1")).toBe(200);
  });

  it("limits sends per address across a shop's tables", async () => {
    const shop = await qrShop(cleanup, { trustProxy: true });
    const names = ["6", "7", "8"];
    for (const name of names) await shop.owner.post("/api/admin/tables", { areaId: null, name });
    const { tables } = await shop.switchOn();
    const line = { productId: shop.product("Roti Canai").id, modifierIds: [], quantity: 1 };
    const statuses = [];
    for (let i = 0; i < 31; i++) {
      const table = tables[i % tables.length] as { url: string };
      const answer = await phone(shop.hub.url, table.url, {
        "x-forwarded-for": "203.0.113.9",
      }).send({
        lines: [line],
      });
      if (answer.status === 200) await shop.pos.rejectGuestRequest(answer.json.id, shop.staffId);
      statuses.push(answer.status);
    }
    expect(statuses.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
    // Another address isn't held up.
    const other = await phone(shop.hub.url, (tables[0] as { url: string }).url, {
      "x-forwarded-for": "203.0.113.10",
    }).send({ lines: [line] });
    expect(other.status).toBe(200);
  });

  it("slows down an address that floods reads or guesses codes", async () => {
    let now = Date.now();
    const shop = await qrShop(cleanup, { clock: () => now, trustProxy: true });
    await shop.switchOn();
    const url = await shop.tableUrl();

    // 300 reads a minute per address.
    const reader = phone(shop.hub.url, url, { "x-forwarded-for": "198.51.100.7" });
    // In batches: macOS queues only 128 connections at a time (kern.ipc.somaxconn) and resets the rest.
    const reads = [];
    for (let sent = 0; sent < 305; sent += 50) {
      const batch = Array.from({ length: Math.min(50, 305 - sent) }, () => reader.menu());
      reads.push(...(await Promise.all(batch)));
    }
    expect(reads.filter((answer) => answer.status === 429)).toHaveLength(5);
    // Another address isn't held up.
    expect(
      (await phone(shop.hub.url, url, { "x-forwarded-for": "198.51.100.8" }).menu()).status,
    ).toBe(200);
    now += 60_001;
    expect((await reader.menu()).status).toBe(200);

    // Twenty wrong codes, then the address is refused even with a right one.
    const guesser = (target: string) =>
      phone(shop.hub.url, target, { "x-forwarded-for": "198.51.100.9" });
    for (let i = 0; i < 20; i++) expect((await guesser(forged()).menu()).status).toBe(404);
    expect((await guesser(forged()).menu()).status).toBe(429);
    expect((await guesser(url).menu()).status).toBe(429);
    now += 10 * 60_000 + 1;
    expect((await guesser(url).menu()).status).toBe(200);
  });

  it("caps lines, quantities, notes and the body's size", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn();
    const guest = phone(shop.hub.url, await shop.tableUrl());
    const roti = shop.product("Roti Canai").id;
    const line = { productId: roti, modifierIds: [], quantity: 1 };
    expect((await guest.send({ lines: Array(21).fill(line) })).status).toBe(400);
    expect((await guest.send({ lines: [{ ...line, quantity: 21 }] })).status).toBe(400);
    expect((await guest.send({ lines: [{ ...line, quantity: 0 }] })).status).toBe(400);
    expect((await guest.send({ lines: [] })).status).toBe(400);
    expect((await guest.send({ lines: [{ ...line, extra: 1 }] })).status).toBe(400);
    expect((await guest.send({ lines: [{ ...line, note: "x".repeat(600) }] })).status).toBe(400);
    expect((await guest.send({ lines: [line], padding: "x".repeat(9000) })).status).toBe(413);
    expect((await guest.send({ lines: [{ ...line, productId: "gone" }] })).status).toBe(409);
    // A long note is cut to 140 characters.
    const long = await guest.send({ lines: [{ ...line, note: "kurang pedas ".repeat(30) }] });
    expect(long.status).toBe(200);
    expect([...long.json.lines[0].note]).toHaveLength(GUEST_LIMITS.note);
  });
});

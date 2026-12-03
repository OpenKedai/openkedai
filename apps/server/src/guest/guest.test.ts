import { KitchenScreen, type KitchenStorage } from "@openkedai/api-client";
import { type Event, type OrderEvent, replayOrder } from "@openkedai/core";
import { afterEach, describe, expect, it } from "vitest";
import { eventually } from "../hub/hub.testkit";
import { GUEST_DEVICE_ID } from "./context";
import { payInFull, phone, qrShop, record } from "./guest.testkit";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

function memoryStorage(): KitchenStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

describe("QR table ordering (M13)", () => {
  it("takes an order from a phone to the POS and, once accepted, to the kitchen display", async () => {
    const shop = await qrShop(cleanup);
    const { hub, pos, counter, staffId } = shop;
    const screen = new KitchenScreen({
      baseUrl: hub.url,
      storage: memoryStorage(),
      onChange: () => {},
    });
    cleanup.push(() => screen.stop());
    await screen.pair(await shop.code(), "Kitchen display");
    screen.selectStation(shop.station);
    await eventually(() => screen.state.feed?.station?.id === shop.station);

    // Off by default: the table's code finds the shop but ordering is off.
    const before = phone(hub.url, await shop.tableUrl());
    expect((await before.menu()).status).toBe(403);
    const { tables } = await shop.switchOn();
    const url = tables.find((row) => row.id === shop.table)?.url ?? "";
    expect(url).toMatch(/^https:\/\/kedai\.example\.my\/guest\/#[A-Za-z0-9_-]{22}$/);
    expect(url).toBe(await shop.tableUrl());

    // The guest sees the menu in their language, and nothing that isn't for them.
    const guest = phone(hub.url, url, { "accept-language": "ms-MY" });
    const menu = await guest.menu();
    expect(menu.status).toBe(200);
    expect(menu.json).toMatchObject({
      shopName: "Kedai Kopi Aminah",
      tableName: "5",
      state: "open",
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
      showBill: false,
    });
    expect(menu.json.products.map((item: { name: string }) => item.name)).toContain("Nasi Lemak");
    expect(menu.text).not.toMatch(/taxCode|sendToKitchen|tenantId|staff|device/i);
    expect(menu.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(menu.headers.get("set-cookie")).toBeNull();
    expect(menu.headers.get("cache-control")).toBe("no-store");

    // A request: ids, quantities and a note with printer control characters in it.
    const nasi = shop.product("Nasi Lemak");
    const egg = shop.modifier("Telur mata");
    const sent = await guest.send({
      lines: [
        {
          productId: nasi.id,
          modifierIds: [egg.id],
          quantity: 2,
          note: "no\u001b@ chilli\u0007\n please‮",
        },
      ],
    });
    expect(sent.status).toBe(200);
    expect(sent.json).toMatchObject({ status: "waiting", total: 2880 });
    expect(sent.json.lines[0]).toMatchObject({ name: "Nasi Lemak", amount: 2880 });
    expect(sent.json.lines[0].note).toBe("no @ chilli please");

    // It reaches the POS, which hears of it at once.
    await eventually(() => counter.guestNotices > 0);
    const waiting = await pos.guest();
    expect(waiting).toMatchObject({ available: true, enabled: true, paused: false });
    expect(waiting.waiting).toHaveLength(1);
    expect(waiting.waiting[0]).toMatchObject({ id: sent.json.id, tableName: "5", total: 2880 });

    // Staff accept it: the hub writes the order events under them and hands them over.
    const started = Date.now();
    const accepted = await pos.acceptGuestRequest(sent.json.id, staffId);
    await counter.open.events.append(accepted.events as Event[]);
    const order = replayOrder(
      (await counter.open.events.forOrder(accepted.orderId)) as OrderEvent[],
    );
    expect(order).toMatchObject({ channel: "dine_in", tableNumber: "5", tableId: shop.table });
    expect(order?.lines.map((line) => [line.name, line.quantity, line.note])).toEqual([
      ["Nasi Lemak", 2, "no @ chilli please"],
    ]);
    expect(order?.lines[0]?.modifiers.map((modifier) => modifier.name)).toEqual(["Telur mata"]);
    expect(order?.lines[0]?.sentToKitchen).toBeTruthy();
    expect(new Set(accepted.events.map((event) => (event as Event).staffId))).toEqual(
      new Set([staffId]),
    );
    expect(new Set(accepted.events.map((event) => (event as Event).deviceId))).toEqual(
      new Set([GUEST_DEVICE_ID]),
    );

    // The kitchen display shows it within a second, sent by the staff member who accepted it.
    await eventually(() => (screen.state.feed?.tickets.length ?? 0) === 1);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(screen.state.feed?.tickets[0]).toMatchObject({ tableNumber: "5", sentByName: "Aminah" });

    // Accepting twice is refused; the guest sees it confirmed.
    await expect(pos.acceptGuestRequest(sent.json.id, staffId)).rejects.toMatchObject({
      status: 409,
    });
    expect((await guest.table()).json.requests.map((r: { status: string }) => r.status)).toEqual([
      "accepted",
    ]);

    // A second request goes into the same order.
    const teh = shop.product("Teh Tarik");
    const ice = shop.modifier("Ais");
    const second = await guest.send({
      lines: [{ productId: teh.id, modifierIds: [ice.id], quantity: 1 }],
    });
    expect(second.json.total).toBe(370);
    const again = await pos.acceptGuestRequest(second.json.id, staffId);
    expect(again.orderId).toBe(accepted.orderId);
    expect(again.events.map((event) => (event as Event).type)).toEqual([
      "order.item_added",
      "order.sent_to_kitchen",
    ]);

    // The party pays: the next guests at the table see nothing of it.
    await eventually(async () => (await counter.orderEventCount(accepted.orderId)) >= 5);
    await payInFull(counter, accepted.orderId);
    await eventually(async () => (await guest.table()).json.requests.length === 0);
    expect((await guest.table()).json).toEqual({ state: "open", requests: [], bill: null });
  }, 20_000);

  it("shows the party's running bill only when the shop chooses to", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn({ showBill: true });
    const guest = phone(shop.hub.url, await shop.tableUrl());
    expect((await guest.table()).json.bill).toBeNull();
    const roti = shop.product("Roti Canai");
    const sent = await guest.send({
      lines: [{ productId: roti.id, modifierIds: [], quantity: 2 }],
    });
    expect((await guest.table()).json.bill).toEqual({ lines: [], total: 0 });
    await shop.pos.acceptGuestRequest(sent.json.id, shop.staffId);
    // RM5.00 of roti, 10% service charge and 6% SST: RM5.80.
    expect((await guest.table()).json.bill).toEqual({
      lines: [{ name: "Roti Canai", quantity: 2, modifiers: [], amount: 500 }],
      total: 580,
    });
  });

  it("lets staff reject, guests cancel, and expires what nobody answers", async () => {
    let now = Date.now();
    const shop = await qrShop(cleanup, { now: () => new Date(now) });
    await shop.switchOn();
    const guest = phone(shop.hub.url, await shop.tableUrl());
    const roti = { productId: shop.product("Roti Canai").id, modifierIds: [], quantity: 1 };
    const one = await guest.send({ lines: [roti] });
    const two = await guest.send({ lines: [roti] });
    await shop.pos.rejectGuestRequest(one.json.id, shop.staffId);
    expect((await guest.cancel(two.json.id)).json.status).toBe("cancelled");
    expect((await guest.cancel(two.json.id)).status).toBe(409);
    await expect(shop.pos.acceptGuestRequest(two.json.id, shop.staffId)).rejects.toMatchObject({
      status: 409,
    });
    const statuses = async () =>
      (await guest.table()).json.requests.map((r: { status: string }) => r.status);
    expect(await statuses()).toEqual(["rejected", "cancelled"]);
    expect((await shop.pos.guest()).waiting).toEqual([]);

    // Nobody answers the third for 20 minutes: it expires, and the guest is told.
    const three = await guest.send({ lines: [roti] });
    expect((await shop.pos.guest()).waiting.map((request) => request.id)).toEqual([three.json.id]);
    now += 21 * 60_000;
    expect((await shop.pos.guest()).waiting).toEqual([]);
    expect(await statuses()).toEqual(["rejected", "cancelled", "expired"]);
  });

  it("asks guests to wait while paused, or until staff seat them when the shop says so", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn({ openTablesOnly: true });
    const guest = phone(shop.hub.url, await shop.tableUrl());
    const line = { productId: shop.product("Roti Canai").id, modifierIds: [], quantity: 1 };
    expect((await guest.menu()).json.state).toBe("seatFirst");
    expect((await guest.send({ lines: [line] })).status).toBe(409);

    // Staff open an order on the table: the guests can order now.
    await record(shop.counter, "seated", "order.opened", {
      channel: "dine_in",
      tableNumber: "5",
      tableId: shop.table,
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
      serviceChargeBase: "before_tax",
    });
    await eventually(async () => (await guest.menu()).json.state === "open");
    const sent = await guest.send({ lines: [line] });
    expect(sent.status).toBe(200);
    // It goes into the order staff opened.
    expect((await shop.pos.acceptGuestRequest(sent.json.id, shop.staffId)).orderId).toBe("seated");

    // The owner pauses QR orders from the POS: the menu still shows, nothing can be sent.
    expect((await shop.pos.pauseGuest(true)).paused).toBe(true);
    expect((await guest.menu()).json.state).toBe("paused");
    const paused = await guest.send({ lines: [line] });
    expect(paused.status).toBe(409);
    expect(paused.json.error).toBe("Ordering by phone is paused. Please order with our staff.");
    await shop.pos.pauseGuest(false);
    expect((await guest.send({ lines: [line] })).status).toBe(200);
  });

  it("accepts on its own only for guests staff have seated", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn({ autoAccept: true });
    const guest = phone(shop.hub.url, await shop.tableUrl());
    const line = { productId: shop.product("Kopi O").id, modifierIds: [], quantity: 1 };
    // Kopi O needs hot or iced.
    expect((await guest.send({ lines: [line] })).json.error).toMatch(/choices/);
    const hot = { ...line, modifierIds: [shop.modifier("Panas").id] };
    // A free table: a photographed QR code can't send food straight to the kitchen.
    const first = await guest.send({ lines: [hot] });
    expect(first.json.status).toBe("waiting");
    await shop.pos.acceptGuestRequest(first.json.id, shop.staffId);
    // Now the table has an open order: the next request goes straight through.
    const second = await guest.send({ lines: [hot] });
    expect(second.json.status).toBe("accepted");
    const status = await shop.pos.guest();
    expect(status.autoAccepted.map((request) => request.id)).toEqual([second.json.id]);
    expect(status.autoAccepted[0]?.auto).toBe(true);
  });

  it("prints a code per sitting that ends when the party pays", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn({ codes: "sitting", autoAccept: true });
    // The permanent code isn't in use now: it answers like any wrong code.
    expect((await phone(shop.hub.url, await shop.tableUrl()).menu()).status).toBe(404);

    const slip = await shop.pos.sittingCode(shop.table, shop.staffId);
    expect(slip.tableName).toBe("5");
    // So the printed slip says orders go straight to the kitchen.
    expect(slip.autoAccept).toBe(true);
    const guest = phone(shop.hub.url, slip.url);
    expect((await guest.menu()).json.tableName).toBe("5");
    const line = { productId: shop.product("Roti Canai").id, modifierIds: [], quantity: 1 };
    // Staff seated them, so with auto-accept on it goes straight to the kitchen as QR ordering.
    const sent = await guest.send({ lines: [line] });
    expect(sent.json.status).toBe("accepted");
    const [auto] = (await shop.pos.guest()).autoAccepted;
    if (!auto?.orderId) throw new Error("not accepted");
    await eventually(async () => (await shop.counter.orderEventCount(auto.orderId ?? "")) >= 3);
    const events = await shop.counter.open.events.forOrder(auto.orderId);
    expect(new Set(events.map((event) => event.staffId))).toEqual(new Set([GUEST_DEVICE_ID]));

    // A reprint while they're eating keeps the party and its order, and the old slip stops.
    const reprint = await shop.pos.sittingCode(shop.table, shop.staffId);
    expect(reprint.partyId).toBe(slip.partyId);
    expect((await guest.menu()).status).toBe(404);
    const same = phone(shop.hub.url, reprint.url);
    expect((await same.table()).json.requests).toHaveLength(1);

    // They pay: the code stops working, and the next party's slip starts afresh.
    await payInFull(shop.counter, auto.orderId);
    await eventually(async () => (await same.menu()).status === 404);
    const next = await shop.pos.sittingCode(shop.table, shop.staffId);
    expect(next.partyId).not.toBe(slip.partyId);
    expect((await phone(shop.hub.url, next.url).table()).json.requests).toEqual([]);
  });

  it("seats new guests apart from an order another group left open at the table", async () => {
    const shop = await qrShop(cleanup);
    await shop.switchOn({ codes: "sitting", autoAccept: true, showBill: true });
    const line = { productId: shop.product("Roti Canai").id, modifierIds: [], quantity: 1 };
    /** Sends a request, accepted at once, and answers the order it went into (staff see it). */
    const order = async (guest: ReturnType<typeof phone>, quantity = 1) => {
      const sent = await guest.send({ lines: [{ ...line, quantity }] });
      expect(sent.json.status).toBe("accepted");
      const accepted = (await shop.pos.guest()).autoAccepted;
      return accepted.find((request) => request.id === sent.json.id)?.orderId;
    };
    const first = phone(shop.hub.url, (await shop.pos.sittingCode(shop.table, shop.staffId)).url);
    const theirs = await order(first);
    expect(theirs).toEqual(expect.any(String));

    // Staff seat a new group at the table, though the first group's order is still open.
    const slip = await shop.pos.sittingCode(shop.table, shop.staffId, { newGuests: true });
    const guest = phone(shop.hub.url, slip.url);
    expect((await guest.table()).json).toMatchObject({ requests: [], bill: { lines: [] } });
    const ours = await order(guest, 2);
    expect(ours).not.toBe(theirs);
    expect((await guest.table()).json.bill.lines).toEqual([
      expect.objectContaining({ name: "Roti Canai", quantity: 2 }),
    ]);

    // The first group's order and code are left as they were.
    expect((await first.table()).json.bill.lines).toHaveLength(1);
    expect(await order(first)).toBe(theirs);

    // A reprint for the same guests keeps the newest party, and only its own order.
    const reprint = await shop.pos.sittingCode(shop.table, shop.staffId);
    expect(reprint.partyId).toBe(slip.partyId);
    const again = phone(shop.hub.url, reprint.url);
    expect(await order(again)).toBe(ours);
    expect((await again.table()).json.bill.lines).toHaveLength(2);
  });

  it("needs an https:// public address to switch on", async () => {
    const shop = await qrShop(cleanup, { publicUrls: ["http://192.168.1.20:8080"] });
    const answer = await shop.owner.post("/api/admin/guest", { enabled: true });
    expect(answer.status).toBe(409);
    const view = (await shop.owner.get("/api/admin/guest")).json;
    expect(view.publicUrl).toBeNull();
    expect(view.tables[0].url).toBeNull();
    expect((await shop.pos.guest()).available).toBe(false);
    await expect(shop.pos.sittingCode(shop.table, shop.staffId)).rejects.toMatchObject({
      status: 409,
    });
  });
});

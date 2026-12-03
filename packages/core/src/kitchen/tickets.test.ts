import { describe, expect, it } from "vitest";
import type { OrderEvent } from "../events";
import { sen } from "../money";
import { addItem, ev, itemPayload, open } from "../order/events.testkit";
import { replayOrder } from "../order/replay";
import { CUSTOM_PRODUCT_ID, type Order } from "../order/types";
import { type KitchenRoute, stationTickets } from "./tickets";

const at = (time: string) => `2026-10-27T${time}:00+08:00`;

function run(orderId: string, ...events: OrderEvent[]): Order {
  const order = replayOrder(events.map((event) => ({ ...event, orderId }) as OrderEvent));
  if (!order) throw new Error("not opened");
  return order;
}

/** Products l1/l2/l3 are food; d1 is a drink. */
const categoryOf = (productId: string) =>
  productId === "product-d1" ? "drinks" : productId === "product-x" ? undefined : "food";
const everything: KitchenRoute = { stationId: "pass", categoryIds: [] };
const grill: KitchenRoute = { stationId: "grill", categoryIds: ["food"] };
const bar: KitchenRoute = { stationId: "bar", categoryIds: ["drinks"] };

const send = (id: string, lineIds: string[], time: string, staffId = "staff-1") =>
  ev(id, "order.sent_to_kitchen", { lineIds }, { occurredAt: at(time), staffId });
const bump = (id: string, stationId: string, lineIds: string[], time: string) =>
  ev(id, "order.kitchen_bumped", { stationId, lineIds }, { occurredAt: at(time) });

const table5 = run(
  "order-0000-ab12",
  open("e01", { tableNumber: "5" }),
  addItem("e02", "l1", 1290),
  ev("e03", "order.item_added", { ...itemPayload("d1", 450), quantity: 2, note: "Less ice" }),
  ev("e04", "order.item_added", {
    ...itemPayload("l2", 900),
    seat: 2,
    modifiers: [{ modifierId: "m", name: "Extra egg", price: sen(200) }],
  }),
  send("e05", ["l1", "d1", "l2"], "12:00"),
  addItem("e06", "l3", 500),
  send("e07", ["l3"], "12:10", "staff-2"),
  ev("e08", "order.fields_set", {
    fields: [
      { fieldId: "pager", label: "Pager", value: "7", receipt: true, kitchen: true },
      { fieldId: "phone", label: "Phone", value: "012", receipt: true, kitchen: false },
    ],
  }),
);

describe("station tickets", () => {
  it("makes one ticket per send, oldest first, with what the kitchen needs", () => {
    const tickets = stationTickets([table5], everything, categoryOf);
    expect(tickets.map((ticket) => ticket.id)).toEqual([
      `order-0000-ab12@${at("12:00")}`,
      `order-0000-ab12@${at("12:10")}`,
    ]);
    expect(tickets[0]).toEqual({
      id: `order-0000-ab12@${at("12:00")}`,
      orderId: "order-0000-ab12",
      reference: "AB12",
      channel: "dine_in",
      tableNumber: "5",
      fields: [{ label: "Pager", value: "7" }],
      sentAt: at("12:00"),
      sentBy: "staff-1",
      lines: [
        { lineId: "l1", quantity: 1, name: "Item l1", modifiers: [], state: "cook" },
        {
          lineId: "d1",
          quantity: 2,
          name: "Item d1",
          modifiers: [],
          note: "Less ice",
          state: "cook",
        },
        {
          lineId: "l2",
          quantity: 1,
          name: "Item l2",
          modifiers: ["Extra egg"],
          seat: 2,
          state: "cook",
        },
      ],
    });
    expect(tickets[1]?.sentBy).toBe("staff-2");
  });

  it("shows a station only the lines of its categories, and no ticket without any", () => {
    const atBar = stationTickets([table5], bar, categoryOf);
    expect(atBar).toHaveLength(1);
    expect(atBar[0]?.lines.map((line) => line.lineId)).toEqual(["d1"]);
    const atGrill = stationTickets([table5], grill, categoryOf);
    expect(atGrill.map((ticket) => ticket.lines.map((line) => line.lineId))).toEqual([
      ["l1", "l2"],
      ["l3"],
    ]);
  });

  it("leaves out lines not sent, and products without a category except on a catch-all", () => {
    const order = run(
      "o2",
      open("e01", { channel: "takeaway" }),
      ev("e02", "order.item_added", { ...itemPayload("x", 100), productId: "product-x" }),
      addItem("e03", "l1", 100),
      send("e04", ["x"], "12:00"),
    );
    expect(stationTickets([order], grill, categoryOf)).toEqual([]);
    const [ticket] = stationTickets([order], everything, categoryOf);
    expect(ticket?.lines.map((line) => line.lineId)).toEqual(["x"]);
    expect(ticket?.tableNumber).toBeUndefined();
    expect(ticket?.channel).toBe("takeaway");
  });

  it("shows a custom amount line (no product, no category) only on a catch-all", () => {
    const order = run(
      "o3",
      open("e01", { channel: "retail", serviceChargeBasisPoints: 0 }),
      ev("e02", "order.item_added", {
        ...itemPayload("c1", 1000, "NT"),
        productId: CUSTOM_PRODUCT_ID,
        priceEntered: true,
      }),
      send("e03", ["c1"], "12:00"),
    );
    const custom = (productId: string) =>
      productId === CUSTOM_PRODUCT_ID ? undefined : categoryOf(productId);
    expect(stationTickets([order], grill, custom)).toEqual([]);
    const [ticket] = stationTickets([order], everything, custom);
    expect(ticket?.channel).toBe("retail");
    expect(ticket?.lines.map((line) => line.lineId)).toEqual(["c1"]);
  });

  it("is done at a station once every line is bumped there, at the last bump", () => {
    const orderEvents = [
      open("e01"),
      addItem("e02", "l1", 100),
      addItem("e03", "d1", 100),
      addItem("e04", "l2", 100),
      send("e05", ["l1", "d1", "l2"], "12:00"),
      bump("e06", "grill", ["l2"], "12:07"),
      bump("e07", "grill", ["l1"], "12:09"),
      bump("e08", "pass", ["l1"], "12:06"),
      bump("e09", "pass", ["d1"], "12:08"),
    ];
    const order = run("o1", ...orderEvents);
    const [atGrill] = stationTickets([order], grill, categoryOf);
    expect(atGrill?.bumped).toEqual({ at: at("12:09"), by: "staff-1" });
    expect(atGrill?.lines.map((line) => line.bumped?.at)).toEqual([at("12:09"), at("12:07")]);
    const [atBar] = stationTickets([order], bar, categoryOf);
    expect(atBar?.bumped).toBeUndefined();
    const [atPass] = stationTickets([order], everything, categoryOf);
    expect(atPass?.bumped).toBeUndefined();
    const passDone = stationTickets(
      [run("o1", ...orderEvents, bump("e10", "pass", ["l2"], "12:10"))],
      everything,
      categoryOf,
    );
    expect(passDone[0]?.bumped?.at).toBe(at("12:10"));
  });

  it("marks voided and moved lines, and shows moved-in lines as their own ticket", () => {
    const from = run(
      "o1",
      open("e01", { tableNumber: "5" }),
      addItem("e02", "l1", 100),
      ev("e03", "order.item_added", { ...itemPayload("l2", 100), quantity: 3 }),
      addItem("e04", "l3", 100),
      send("e05", ["l1", "l2", "l3"], "12:00"),
      ev("e06", "order.item_voided", { lineId: "l3", reason: "Changed mind" }),
      ev(
        "e07",
        "order.items_moved_out",
        {
          moveId: "mv1",
          toOrderId: "o2",
          lines: [
            { lineId: "l1", quantity: 1 },
            { lineId: "l2", quantity: 1 },
          ],
        },
        { occurredAt: at("12:20") },
      ),
    );
    const moved = (lineId: string, fromLineId: string) => ({
      ...itemPayload(lineId, 100),
      fromLineId,
      sentToKitchen: true,
    });
    const to = run(
      "o2",
      open("e11", { tableNumber: "7" }),
      addItem("e12", "n1", 100),
      ev(
        "e13",
        "order.items_moved_in",
        { moveId: "mv1", fromOrderId: "o1", lines: [moved("m1", "l1"), moved("m2", "l2")] },
        { occurredAt: at("12:20") },
      ),
    );
    const tickets = stationTickets([to, from], everything, categoryOf);
    expect(tickets.map((ticket) => [ticket.orderId, ticket.sentAt, ticket.movedFrom])).toEqual([
      ["o1", at("12:00"), undefined],
      ["o2", at("12:20"), "o1"],
    ]);
    expect(tickets[0]?.lines.map((line) => [line.lineId, line.quantity, line.state])).toEqual([
      ["l1", 1, "moved"],
      ["l2", 2, "cook"],
      ["l3", 1, "voided"],
    ]);
    expect(tickets[1]?.lines.map((line) => line.lineId)).toEqual(["m1", "m2"]);
  });

  it("clears a ticket with nothing left to cook, at the last void or move", () => {
    const order = run(
      "o1",
      open("e01"),
      addItem("e02", "l1", 100),
      addItem("e03", "l2", 100),
      send("e04", ["l1", "l2"], "12:00"),
      ev(
        "e05",
        "order.item_voided",
        { lineId: "l1", reason: "Changed mind" },
        { occurredAt: at("12:03") },
      ),
      ev(
        "e06",
        "order.items_moved_out",
        { moveId: "mv1", toOrderId: "o2", lines: [{ lineId: "l2", quantity: 1 }] },
        { occurredAt: at("12:05") },
      ),
    );
    const [ticket] = stationTickets([order], everything, categoryOf);
    expect(ticket?.cleared).toEqual({ at: at("12:05"), reason: "nothingToCook" });
    expect(ticket?.bumped).toBeUndefined();
  });

  it("is done when every line left to cook is bumped, whatever happened to the others", () => {
    const order = run(
      "o1",
      open("e01"),
      addItem("e02", "l1", 100),
      addItem("e03", "l2", 100),
      send("e04", ["l1", "l2"], "12:00"),
      ev("e05", "order.item_voided", { lineId: "l2", reason: "Changed mind" }),
      bump("e06", "pass", ["l1"], "12:08"),
    );
    const [ticket] = stationTickets([order], everything, categoryOf);
    expect(ticket?.bumped?.at).toBe(at("12:08"));
    expect(ticket?.cleared).toBeUndefined();
  });

  it("clears a paid order's tickets only where the station asks for it", () => {
    const paid = run(
      "o1",
      open("e01"),
      addItem("e02", "l1", 100),
      send("e03", ["l1"], "12:00"),
      ev("e04", "order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: sen(100),
        rounding: sen(0),
      }),
      ev("e05", "order.closed", { receiptNumber: "K1-T1-0001" }, { occurredAt: at("12:30") }),
    );
    const [kept] = stationTickets([paid], everything, categoryOf);
    expect(kept?.cleared).toBeUndefined();
    const [cleared] = stationTickets([paid], { ...everything, clearWhenPaid: true }, categoryOf);
    expect(cleared?.cleared).toEqual({ at: at("12:30"), reason: "paid" });
    // A ticket the kitchen finished stays finished, at its bump.
    const bumped = run(
      "o1",
      open("e01"),
      addItem("e02", "l1", 100),
      send("e03", ["l1"], "12:00"),
      bump("e04", "pass", ["l1"], "12:10"),
      ev("e05", "order.closed", { receiptNumber: "K1-T1-0001" }, { occurredAt: at("12:30") }),
    );
    const [done] = stationTickets([bumped], { ...everything, clearWhenPaid: true }, categoryOf);
    expect(done?.bumped?.at).toBe(at("12:10"));
    expect(done?.cleared).toBeUndefined();
  });

  it("orders tickets sent at the same moment by order id", () => {
    const make = (orderId: string) =>
      run(orderId, open("e01"), addItem("e02", "l1", 100), send("e03", ["l1"], "12:00"));
    const tickets = stationTickets([make("o2"), make("o1")], everything, categoryOf);
    expect(tickets.map((ticket) => ticket.orderId)).toEqual(["o1", "o2"]);
  });
});

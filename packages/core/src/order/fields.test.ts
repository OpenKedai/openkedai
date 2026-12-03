import { describe, expect, it } from "vitest";
import { sen } from "../money";
import { ev, open } from "./events.testkit";
import { replayOrder } from "./replay";

const field = (fieldId: string, value: string, print = { receipt: true, kitchen: false }) => ({
  fieldId,
  label: fieldId === "plate" ? "Car plate" : "Pager",
  value,
  ...print,
});

describe("order fields (ADR 0018)", () => {
  it("are set, changed in place and cleared by later events", () => {
    const order = replayOrder([
      open("e01", { channel: "takeaway" }),
      ev("e02", "order.fields_set", { fields: [field("plate", "WXY 1234"), field("pager", "7")] }),
      ev("e03", "order.fields_set", { fields: [field("plate", "WXY 4321")] }),
    ]);
    expect(order?.fields).toEqual([field("plate", "WXY 4321"), field("pager", "7")]);

    const cleared = replayOrder([
      open("e01"),
      ev("e02", "order.fields_set", { fields: [field("plate", "WXY 1234")] }),
      ev("e03", "order.fields_set", { fields: [field("plate", "")] }),
    ]);
    expect(cleared).not.toHaveProperty("fields");

    const partlyCleared = replayOrder([
      open("e01"),
      ev("e02", "order.fields_set", { fields: [field("plate", "A"), field("pager", "1")] }),
      ev("e03", "order.fields_set", { fields: [field("plate", "")] }),
    ]);
    expect(partlyCleared?.fields).toEqual([field("pager", "1")]);
  });

  it("can't change a closed order", () => {
    const order = replayOrder([
      open("e01"),
      ev("e02", "order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: sen(0),
        rounding: sen(0),
      }),
      ev("e03", "order.closed", { receiptNumber: "KL1-T1-0001" }),
      ev("e04", "order.fields_set", { fields: [field("plate", "late")] }),
    ]);
    expect(order).not.toHaveProperty("fields");
    expect(order?.conflicts).toEqual([{ eventId: "e04", reason: "The order is closed" }]);
  });
});

import type { PosExtras } from "@openkedai/core";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import { contributionsSchema, mergeExtras, posExtrasSchema } from "./extras";

describe("contributions", () => {
  it("fill in defaults and produce core's PosExtras", () => {
    const parsed = contributionsSchema.parse({
      tenders: [{ id: "grabpay", name: "GrabPay", method: "ewallet" }],
      receiptBlocks: [{ id: "survey", qr: "https://x.my/{receiptNumber}" }],
      orderFields: [{ id: "plate", label: { en: "Car plate", ms: "No. plat" }, type: "text" }],
    });
    expect(parsed).toEqual({
      tenders: [
        { id: "grabpay", name: "GrabPay", method: "ewallet", reference: "none", last4: "none" },
      ],
      receiptBlocks: [{ id: "survey", qr: "https://x.my/{receiptNumber}" }],
      orderFields: [
        {
          id: "plate",
          label: { en: "Car plate", ms: "No. plat" },
          type: "text",
          required: false,
          maxLength: 60,
          print: { receipt: false, kitchen: false },
        },
      ],
    });
    expect(contributionsSchema.parse({})).toEqual({
      tenders: [],
      receiptBlocks: [],
      orderFields: [],
    });
    expectTypeOf<z.output<typeof contributionsSchema>>().toExtend<PosExtras>();
    expect(
      contributionsSchema.parse({
        tenders: [
          {
            id: "reader",
            name: "Card reader",
            method: "card",
            last4: "optional",
            integrated: true,
          },
        ],
      }).tenders,
    ).toEqual([
      {
        id: "reader",
        name: "Card reader",
        method: "card",
        reference: "none",
        last4: "optional",
        integrated: true,
      },
    ]);
  });

  it("reject cash tenders, empty blocks, duplicate ids and unknown keys", () => {
    const bad = [
      { tenders: [{ id: "c", name: "Cash", method: "cash" }] },
      { receiptBlocks: [{ id: "empty" }] },
      { orderFields: [1, 2].map(() => ({ id: "same", label: "A", type: "text" })) },
      { tenders: [{ id: "Bad Id", name: "X", method: "card" }] },
      { tenders: [{ id: "x", name: { ms: "Tiada en" }, method: "card" }] },
      { webhooks: [] },
    ];
    for (const input of bad)
      expect(contributionsSchema.safeParse(input).success, JSON.stringify(input)).toBe(false);
  });
});

describe("mergeExtras", () => {
  it("prefixes ids with their source, keeping each source's order", () => {
    const grab = contributionsSchema.parse({
      tenders: [{ id: "grabpay", name: "GrabPay", method: "ewallet" }],
    });
    const drive = contributionsSchema.parse({
      tenders: [{ id: "grabpay", name: "Also GrabPay", method: "qr" }],
      orderFields: [{ id: "plate", label: "Plate", type: "text" }],
    });
    const merged = mergeExtras([
      { source: "grab", extras: grab },
      { source: "drive-thru", extras: drive },
    ]);
    expect(merged.tenders.map((t) => t.id)).toEqual(["grab:grabpay", "drive-thru:grabpay"]);
    expect(merged.orderFields.map((f) => f.id)).toEqual(["drive-thru:plate"]);
    expect(posExtrasSchema.parse(merged)).toEqual(merged);
    expect(posExtrasSchema.safeParse(grab).success).toBe(false);
  });
});

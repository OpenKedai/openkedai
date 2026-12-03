import { catalogSnapshotSchema, hubInfoSchema, paymentOutcomeSchema } from "@openkedai/sync";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createHubClient } from "./hub";
import { lenient } from "./lenient";

/** A field a newer hub might add, at every level of an answer. */
const NEW = "addedInALaterRelease";

describe("reading a newer hub's answers (ADR 0036)", () => {
  it("drops fields it doesn't know at any depth, and still checks the ones it does", () => {
    const strict = z.strictObject({
      name: z.string(),
      rows: z.array(z.strictObject({ id: z.string(), seats: z.number() })).optional(),
      outcome: z.discriminatedUnion("state", [
        z.strictObject({ state: z.literal("approved"), amount: z.number() }),
        z.strictObject({ state: z.literal("declined") }),
      ]),
      price: z.number().transform((sen) => sen / 100),
      tags: z.record(z.string(), z.strictObject({ on: z.boolean() })).nullable(),
    });
    const answer = {
      name: "Kedai",
      [NEW]: 1,
      rows: [{ id: "t5", seats: 4, [NEW]: true }],
      outcome: { state: "approved", amount: 1496, [NEW]: "x" },
      price: 1290,
      tags: { a: { on: true, [NEW]: 2 } },
    };
    expect(strict.safeParse(answer).success).toBe(false);
    expect(lenient(strict).parse(answer)).toEqual({
      name: "Kedai",
      rows: [{ id: "t5", seats: 4 }],
      outcome: { state: "approved", amount: 1496 },
      price: 12.9,
      tags: { a: { on: true } },
    });
    // What it knows is still checked.
    expect(lenient(strict).safeParse({ ...answer, rows: [{ id: "t5", seats: "4" }] }).success).toBe(
      false,
    );
    // The strict schema itself is unchanged: the hub keeps checking requests with it.
    expect(strict.safeParse(answer).success).toBe(false);
  });

  it("reads a catalog with a column a newer hub added to its rows", () => {
    const snapshot = {
      revision: 7,
      rows: {
        outlets: [],
        categories: [],
        modifierGroups: [],
        products: [],
        modifiers: [],
        staff: [],
        devices: [],
        tables: [
          {
            id: "t5",
            tenantId: "shop-1",
            outletId: "outlet-1",
            areaId: null,
            name: "5",
            seats: 4,
            sortOrder: 0,
            version: 3,
            updatedAt: "2026-10-29T10:00:00.000+08:00",
            archivedAt: null,
            [NEW]: "a later column",
          },
        ],
      },
    };
    const strict = catalogSnapshotSchema.safeParse(snapshot);
    expect(strict.success).toBe(false);
    const read = lenient(catalogSnapshotSchema).parse(snapshot);
    expect(read.rows.tables?.[0]).toMatchObject({ id: "t5", name: "5" });
    expect(read.rows.tables?.[0]).not.toHaveProperty(NEW);
  });

  it("reads a payment outcome and hub info with fields it doesn't know", () => {
    const outcome = { state: "approved", amount: 1496, ref: "pi_1", [NEW]: { nested: true } };
    expect(paymentOutcomeSchema.safeParse(outcome).success).toBe(false);
    expect(lenient(paymentOutcomeSchema).parse(outcome)).toEqual({
      state: "approved",
      amount: 1496,
      ref: "pi_1",
    });
    const info = hubInfoSchema.safeParse({});
    // Hub info's own shape is checked as before; only extra fields are let through.
    expect(lenient(hubInfoSchema).safeParse({}).success).toBe(info.success);
  });

  it("is how the client reads every answer", async () => {
    // A newer hub's answer to "how does this payment stand", with fields this app doesn't know.
    const answer = {
      attemptId: "01JBPAYMENT0000000000000000",
      state: "pending",
      outcome: { state: "pending", display: { kind: "qr", payload: "x" }, [NEW]: 1 },
      [NEW]: { later: true },
    };
    const client = createHubClient({
      baseUrl: "http://hub.test",
      token: "t",
      fetch: async () => ({
        ok: true,
        status: 200,
        json: async () => answer,
        text: async () => JSON.stringify(answer),
      }),
    });
    const reply = await client.paymentStatus("01JBPAYMENT0000000000000000");
    expect(reply.state).toBe("pending");
    expect(reply).not.toHaveProperty(NEW);
    expect(reply.outcome).not.toHaveProperty(NEW);
  });
});

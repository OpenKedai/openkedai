import { createOutlet, exportCatalogRows, saveBusinessProfile } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import {
  catalogPushSchema,
  catalogRowsSchema,
  catalogSnapshotSchema,
  claimRequestSchema,
  gunzipJson,
  outletRowSchema,
} from "@openkedai/sync";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createHubClient } from "./hub";
import { lenient } from "./lenient";

/** The catalog schemas of the release before organizations (ADR 0033), strict as a hub's are. */
const olderRows = catalogRowsSchema
  .omit({ organizations: true })
  .extend({ outlets: z.array(outletRowSchema.omit({ organizationId: true })).max(50) });
const olderPush = z.strictObject({ rows: olderRows });
const olderClaim = claimRequestSchema.extend({ catalog: olderRows });
const olderSnapshot = catalogSnapshotSchema.extend({ rows: olderRows });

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

/** A shop's catalog rows as this release has them, with the organization and its profile. */
async function rows() {
  const open = await openDatabase(":memory:");
  await createOutlet(open.db, {
    id: "kl1",
    tenantId: "shop-1",
    code: "KL1",
    name: "Kedai",
    country: "MY",
  });
  await saveBusinessProfile(open.db, "kl1", profile);
  const exported = await exportCatalogRows(open.db, "shop-1");
  open.close();
  return exported;
}

describe("organizations across releases (ADR 0033)", () => {
  it("sends a hub only what a hub from before them takes", async () => {
    const catalog = await rows();
    expect(catalog.organizations).toHaveLength(1);
    expect(olderRows.safeParse(catalog).success).toBe(false);

    const bodies: unknown[] = [];
    const answers: Record<string, unknown> = {
      "/api/hub/claim": {
        tenantId: "shop-1",
        outletId: "kl1",
        deviceId: "d1",
        deviceCode: "T1",
        deviceToken: "x".repeat(43),
        hubName: "Hub",
      },
      "/api/catalog": { revision: 2, applied: 1, stale: [] },
    };
    const client = createHubClient({
      baseUrl: "http://hub.test",
      token: "t",
      fetch: async (url, init) => {
        bodies.push(gunzipJson(init?.body as Uint8Array));
        const answer = answers[new URL(url).pathname];
        return { ok: true, status: 200, json: async () => answer, text: async () => "" };
      },
    });
    await client.claim({
      setupCode: "K7QM-2XPA",
      tenantId: "shop-1",
      outletId: "kl1",
      device: { id: "d1", code: "T1", name: "Counter" },
      catalog,
    });
    await client.pushCatalog(catalog);

    const [claim, push] = bodies;
    expect(olderClaim.parse(claim).catalog.outlets[0]?.businessProfile).toEqual(profile);
    expect(olderPush.parse(push).rows.outlets[0]?.businessProfile).toEqual(profile);
  });

  it("lets an older app read this hub's catalog, with the profile on the outlet", async () => {
    const catalog = await rows();
    const snapshot = { revision: 3, rows: catalog };
    expect(olderSnapshot.safeParse(snapshot).success).toBe(false);
    const read = lenient(olderSnapshot).parse(snapshot);
    expect(read.rows).not.toHaveProperty("organizations");
    expect(read.rows.outlets[0]).not.toHaveProperty("organizationId");
    expect(read.rows.outlets[0]?.businessProfile).toEqual(profile);
  });

  it("reads what an older app sends", async () => {
    // An older app's rows: what it read of this hub's catalog, which it sends back as it is.
    const older = lenient(olderRows).parse(await rows());
    const read = catalogPushSchema.parse({ rows: older });
    expect(read.rows.organizations).toEqual([]);
    expect(read.rows.outlets[0]).toMatchObject({ organizationId: null, businessProfile: profile });
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BusinessProfile } from "@openkedai/core";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { journal, migrations } from "../migrations.generated";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  applyCatalogRows,
  createOutlet,
  exportCatalogRows,
  getOrganization,
  getOutlet,
  getOutletWithProfile,
  saveBusinessProfile,
  updateOutlet,
} from "./index";

const profile = (tin = "C12345678900"): BusinessProfile => ({
  legalName: "Kedai Kopi Aminah Sdn. Bhd.",
  tin,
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
});

const outlet = { id: "kl1", tenantId: "t1", code: "KL1", name: "Kedai", country: "MY" };

let device: OpenDatabase;
let hub: OpenDatabase;
beforeEach(async () => {
  device = await openDatabase(":memory:");
  hub = await openDatabase(":memory:");
});
afterEach(() => {
  device.close();
  hub.close();
});

describe("organizations (ADR 0033)", () => {
  it("are made with a tenant's first outlet, with the tenant's id, and shared by its outlets", async () => {
    const kl1 = await createOutlet(device.db, outlet);
    expect(kl1.organizationId).toBe("t1");
    const pj1 = await createOutlet(device.db, { ...outlet, id: "pj1", code: "PJ1" });
    expect(pj1.organizationId).toBe("t1");
    expect(await getOrganization(device.db, "t1")).toMatchObject({
      tenantId: "t1",
      businessProfile: null,
      version: 1,
    });
  });

  it("hold the business profile, copied to their outlets for older releases", async () => {
    await createOutlet(device.db, outlet);
    await createOutlet(device.db, { ...outlet, id: "pj1", code: "PJ1" });
    await saveBusinessProfile(device.db, "kl1", profile());
    expect(await getOrganization(device.db, "t1")).toMatchObject({
      businessProfile: profile(),
      version: 2,
    });
    for (const id of ["kl1", "pj1"]) {
      expect(await getOutlet(device.db, id)).toMatchObject({
        businessProfile: profile(),
        version: 2,
      });
    }
    expect((await getOutletWithProfile(device.db, "kl1"))?.businessProfile?.tin).toBe(
      "C12345678900",
    );
    expect(await getOutletWithProfile(device.db, "nope")).toBeUndefined();
    await expect(saveBusinessProfile(device.db, "nope", profile())).rejects.toThrow(/not found/);
  });

  it("are what counts: an outlet's own copy is read only when it has no organization", async () => {
    await createOutlet(device.db, outlet);
    await saveBusinessProfile(device.db, "kl1", profile());
    // Something wrote only the outlet's copy: the organization still counts.
    const { organizations, outlets } = await import("../schema");
    const { eq } = await import("drizzle-orm");
    await device.db
      .update(outlets)
      .set({ businessProfile: profile("C99999999990") })
      .where(eq(outlets.id, "kl1"));
    expect((await getOutletWithProfile(device.db, "kl1"))?.businessProfile?.tin).toBe(
      "C12345678900",
    );
    // An outlet without one (a row from an older release) keeps its own.
    await device.db.update(outlets).set({ organizationId: null }).where(eq(outlets.id, "kl1"));
    expect((await getOutletWithProfile(device.db, "kl1"))?.businessProfile?.tin).toBe(
      "C99999999990",
    );
    // Saving links it again.
    await device.db.delete(organizations);
    await saveBusinessProfile(device.db, "kl1", profile());
    expect((await getOutlet(device.db, "kl1"))?.organizationId).toBe("t1");
  });
});

describe("the organizations migration", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "openkedai-org-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** A database file as the release before this migration left it, with some outlets. */
  function olderDatabase(outlets: { id: string; tenant: string; profile?: BusinessProfile }[]) {
    const path = join(dir, "shop.sqlite");
    const sqlite = new Database(path);
    const index = journal.entries.findIndex((entry) => entry.tag.endsWith("_organizations"));
    sqlite.exec(
      `CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`,
    );
    for (const entry of journal.entries.slice(0, index)) {
      sqlite.exec(migrations[`m${String(entry.idx).padStart(4, "0")}`] ?? "");
      sqlite
        .prepare(`INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)`)
        .run(entry.tag, entry.when);
    }
    const insert = sqlite.prepare(
      `INSERT INTO outlets (id, tenant_id, code, name, country, business_profile, version, updated_at)
       VALUES (?, ?, 'KL1', 'Kedai', 'MY', ?, 3, '2026-10-01T00:00:00.000Z')`,
    );
    for (const row of outlets) {
      insert.run(row.id, row.tenant, row.profile ? JSON.stringify(row.profile) : null);
    }
    sqlite.close();
    return path;
  }

  it("gives each tenant one organization with the profile its outlet had", async () => {
    const path = olderDatabase([
      { id: "kl1", tenant: "t1", profile: profile() },
      { id: "pj1", tenant: "t1" },
      { id: "jb1", tenant: "t2" },
    ]);
    const open = await openDatabase(path);
    expect(await getOrganization(open.db, "t1")).toMatchObject({
      tenantId: "t1",
      businessProfile: profile(),
      version: 1,
      updatedAt: "2026-10-01T00:00:00.000Z",
      archivedAt: null,
    });
    expect(await getOrganization(open.db, "t2")).toMatchObject({ businessProfile: null });
    for (const [id, organizationId] of [
      ["kl1", "t1"],
      ["pj1", "t1"],
      ["jb1", "t2"],
    ] as const) {
      // Linked without a new version: nothing to sync, and every side does the same.
      expect(await getOutlet(open.db, id)).toMatchObject({ organizationId, version: 3 });
    }
    expect((await getOutletWithProfile(open.db, "pj1"))?.businessProfile).toEqual(profile());
    open.close();
  });
});

describe("organizations in catalog sync", () => {
  it("reach devices from the hub, but devices never push them", async () => {
    await createOutlet(hub.db, outlet);
    await saveBusinessProfile(hub.db, "kl1", profile());
    const snapshot = await exportCatalogRows(hub.db, "t1");
    expect(snapshot.organizations).toEqual([
      expect.objectContaining({ id: "t1", businessProfile: profile(), version: 2 }),
    ]);
    const applied = await applyCatalogRows(device.db, snapshot, "device");
    expect(applied).toEqual({ applied: 2, stale: [] });
    expect((await getOutletWithProfile(device.db, "kl1"))?.businessProfile).toEqual(profile());
    expect((await exportCatalogRows(device.db, "t1", "")).organizations).toEqual([]);
  });

  it("stay the hub's when a device pushes an outlet, even one with an older copy of the profile", async () => {
    // The shop moves to the hub from its device: the hub makes the same organization.
    await createOutlet(device.db, { ...outlet, businessProfile: profile() });
    const moved = await exportCatalogRows(device.db, "t1");
    await applyCatalogRows(hub.db, moved, "hub");
    expect(await getOrganization(hub.db, "t1")).toMatchObject({ businessProfile: profile() });
    expect((await getOutlet(hub.db, "kl1"))?.organizationId).toBe("t1");

    // The owner changes the profile on the hub; an older device, which only knows the outlet,
    // changes a setting offline and pushes its outlet with the profile it had.
    await saveBusinessProfile(hub.db, "kl1", profile("C11111111110"));
    await updateOutlet(device.db, "kl1", { name: "Kedai Baru" });
    await updateOutlet(device.db, "kl1", { phone: "03-1234 5678" });
    const [older] = (await exportCatalogRows(device.db, "t1")).outlets;
    if (!older) throw new Error("No outlet");
    const pushed = { ...older, organizationId: null, businessProfile: profile() };
    // A device's organizations are ignored too.
    const ignored = {
      id: "t1",
      tenantId: "t1",
      businessProfile: null,
      version: 99,
      updatedAt: older.updatedAt,
      archivedAt: null,
    };
    const result = await applyCatalogRows(
      hub.db,
      { ...moved, organizations: [ignored], outlets: [pushed] },
      "hub",
    );
    expect(result.stale).toEqual([]);
    expect(await getOutlet(hub.db, "kl1")).toMatchObject({
      name: "Kedai Baru",
      organizationId: "t1",
      businessProfile: profile("C11111111110"),
    });
    expect(await getOrganization(hub.db, "t1")).toMatchObject({
      businessProfile: profile("C11111111110"),
      version: 2,
    });
  });

  it("follow the outlet's profile on a device whose hub predates them", async () => {
    await createOutlet(device.db, outlet);
    // An older hub sends its outlet with no link and no organizations, and keeps the profile there.
    const [row] = (await exportCatalogRows(device.db, "t1")).outlets;
    if (!row) throw new Error("No outlet");
    const fromOlderHub = {
      ...(await exportCatalogRows(device.db, "t1")),
      organizations: [],
      outlets: [{ ...row, organizationId: null, businessProfile: profile(), version: 2 }],
    };
    await applyCatalogRows(device.db, fromOlderHub, "device");
    expect((await getOutlet(device.db, "kl1"))?.organizationId).toBe("t1");
    expect((await getOutletWithProfile(device.db, "kl1"))?.businessProfile).toEqual(profile());

    // A new device joining that hub makes its organization from the outlet too.
    const joining = await openDatabase(":memory:");
    await applyCatalogRows(joining.db, fromOlderHub, "device");
    expect(await getOrganization(joining.db, "t1")).toMatchObject({ businessProfile: profile() });
    joining.close();
  });
});

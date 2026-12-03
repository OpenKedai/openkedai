import { sen } from "@openkedai/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { schema } from "../index";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  applyCatalogRows,
  archive,
  createAttempt,
  createOutlet,
  EMPTY_CATALOG_ROWS,
  exportCatalogRows,
  loadAttempt,
  loadTenders,
  openAttempts,
  saveTender,
  TenderNameTakenError,
  updateAttempt,
} from "./index";

const scope = { tenantId: "t1", outletId: "kl1" };
let open: OpenDatabase;

beforeEach(async () => {
  open = await openDatabase(":memory:");
  await createOutlet(open.db, {
    id: "kl1",
    tenantId: "t1",
    code: "KL1",
    name: "Kedai",
    country: "MY",
  });
});
afterEach(() => open.close());

describe("payment types", () => {
  it("saves the owner's payment types, sorted, and hides archived ones", async () => {
    const qr = await saveTender(open.db, scope, {
      name: " DuitNow (Maybank QR) ",
      method: "qr",
      reference: "optional",
      sortOrder: 2,
    });
    const card = await saveTender(open.db, scope, {
      name: "Maybank card",
      method: "card",
      reference: "required",
      last4: "optional",
      sortOrder: 1,
    });
    expect(
      (await loadTenders(open.db, scope)).map((t) => [t.name, t.method, t.reference, t.last4]),
    ).toEqual([
      ["Maybank card", "card", "required", "optional"],
      ["DuitNow (Maybank QR)", "qr", "optional", "none"],
    ]);

    await saveTender(open.db, scope, { id: card, name: "GHL card", method: "card" });
    const renamed = (await loadTenders(open.db, scope)).find((t) => t.id === card);
    expect(renamed).toMatchObject({ name: "GHL card", reference: "none", version: 2 });

    await archive(open.db, scope, schema.tenders, [qr]);
    expect((await loadTenders(open.db, scope)).map((t) => t.name)).toEqual(["GHL card"]);
  });

  it("keeps names unique and not empty", async () => {
    const id = await saveTender(open.db, scope, { name: "Maybank card", method: "card" });
    await expect(
      saveTender(open.db, scope, { name: "maybank CARD", method: "qr" }),
    ).rejects.toThrow(TenderNameTakenError);
    await saveTender(open.db, scope, { id, name: "Maybank Card", method: "card" });
    await expect(saveTender(open.db, scope, { name: "  ", method: "card" })).rejects.toThrow(
      RangeError,
    );
  });

  it("travel with the catalog to another device", async () => {
    await saveTender(open.db, scope, { name: "Maybank card", method: "card", last4: "required" });
    const rows = await exportCatalogRows(open.db, "t1");
    expect(rows.tenders).toHaveLength(1);
    const other = await openDatabase(":memory:");
    await applyCatalogRows(other.db, { ...EMPTY_CATALOG_ROWS, ...rows }, "device");
    expect((await loadTenders(other.db, scope)).map((t) => [t.name, t.last4])).toEqual([
      ["Maybank card", "required"],
    ]);
    other.close();
  });
});

describe("payment attempts", () => {
  const attempt = (id: string, orderId = "o1") => ({
    id,
    orderId,
    tenderId: "stripe:reader",
    tenderName: "Card reader",
    method: "card" as const,
    amount: sen(1870),
    state: "pending" as const,
    deviceId: "d1",
    staffId: "s1",
  });

  it("keeps each attempt and its last answer, and lists the open ones oldest first", async () => {
    await createAttempt(open.db, scope, { ...attempt("a1"), partId: "p1", shiftId: "sh1" });
    await createAttempt(open.db, scope, attempt("a2", "o2"));
    await createAttempt(open.db, scope, attempt("a3"));
    await updateAttempt(open.db, "a1", "approved", {
      state: "approved",
      amount: sen(1870),
      ref: "pi_1",
    });
    await updateAttempt(open.db, "a3", "declined", { state: "declined", reason: "Card declined" });

    expect(await loadAttempt(open.db, "a1")).toMatchObject({
      partId: "p1",
      shiftId: "sh1",
      state: "approved",
      outcome: { state: "approved", amount: 1870, ref: "pi_1" },
    });
    const a2 = await loadAttempt(open.db, "a2");
    expect(a2).not.toHaveProperty("partId");
    expect(a2).not.toHaveProperty("outcome");
    expect((await openAttempts(open.db)).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect((await openAttempts(open.db, "o1")).map((a) => a.id)).toEqual(["a1"]);
    await updateAttempt(open.db, "a1", "recorded");
    expect(await loadAttempt(open.db, "a1")).toMatchObject({
      state: "recorded",
      outcome: { ref: "pi_1" },
    });
    expect(await loadAttempt(open.db, "missing")).toBeUndefined();
  });
});

import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { describeEventStoreContract } from "../event-store/contract";
import {
  createOutlet,
  getOrganization,
  getOutletWithProfile,
  loadCatalog,
  saveBusinessProfile,
  saveCategory,
  saveProduct,
} from "../repos";
import { expoClientOn } from "./expo-shim.testkit";
import { openDeviceDatabase } from "./expo-sqlite";

describeEventStoreContract("expo-sqlite (Drizzle expo driver)", async () => {
  const sqlite = new Database(":memory:");
  const { events } = await openDeviceDatabase(expoClientOn(sqlite));
  return {
    store: events,
    close: () => {
      sqlite.close();
    },
  };
});

describe("expo-sqlite repositories", () => {
  it("run on the expo driver", async () => {
    const sqlite = new Database(":memory:");
    const { db } = await openDeviceDatabase(expoClientOn(sqlite));
    const scope = { tenantId: "t1", outletId: "kl1" };
    await createOutlet(db, {
      id: "kl1",
      tenantId: "t1",
      code: "KL1",
      name: "Kedai",
      country: "MY",
    });
    // The organization (ADR 0033): made with the outlet, and holding the business profile.
    await saveBusinessProfile(db, "kl1", {
      legalName: "Kedai Sdn. Bhd.",
      tin: "C12345678900",
      idType: "BRN",
      idNumber: "202001234567",
      activityCode: "56302",
      activity: "Coffee shops",
      email: "",
      address: { lines: ["1 Jalan"], city: "KL", postcode: "50450", state: "14", country: "MYS" },
      taxTypes: {},
    });
    expect((await getOutletWithProfile(db, "kl1"))?.organizationId).toBe("t1");
    expect((await getOrganization(db, "t1"))?.businessProfile?.tin).toBe("C12345678900");
    const category = await saveCategory(db, scope, { name: "Drinks" });
    await saveProduct(db, scope, {
      categoryId: category,
      name: "Kopi",
      price: 220,
      taxCode: "SR6",
      serviceCharge: false,
    });
    const catalog = await loadCatalog(db, scope);
    expect(catalog.products[0]).toMatchObject({
      name: "Kopi",
      serviceCharge: false,
      sendToKitchen: true,
    });
    sqlite.close();
  });
});

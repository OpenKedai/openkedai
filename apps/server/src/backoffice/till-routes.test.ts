import { generatedCode } from "@openkedai/core";
import { afterEach, describe, expect, it } from "vitest";
import { startHub } from "../hub/hub.testkit";
import { browser, wizard } from "./backoffice.testkit";

const hubs: Awaited<ReturnType<typeof startHub>>[] = [];
afterEach(async () => {
  for (const hub of hubs.splice(0)) await hub.app.close();
});

async function shop() {
  const h = await startHub();
  hubs.push(h);
  const owner = browser(h.url);
  expect((await owner.post("/api/setup", { ...wizard(), sampleMenu: false })).status).toBe(200);
  return owner;
}

const item = (barcodes: string[]) => ({
  categoryId: null,
  name: `Roti ${barcodes.join(" ")}`,
  price: 250,
  taxCode: "NT",
  barcodes,
});

describe("shop-made barcodes in the back office (ADR 0042)", () => {
  it("gives the next code of the hub's segment, past every code there", async () => {
    const owner = await shop();
    expect((await owner.post("/api/admin/products/next-code")).json).toEqual({
      code: generatedCode(0, 1),
    });
    // A till's segment doesn't count for the hub's.
    expect(
      (await owner.post("/api/admin/products", item([generatedCode(0, 7), generatedCode(3, 9)])))
        .status,
    ).toBe(200);
    expect((await owner.post("/api/admin/products/next-code")).json).toEqual({
      code: generatedCode(0, 8),
    });
  });

  it("refuses a receipt's code as an item's barcode, with its own message", async () => {
    const owner = await shop();
    const refused = await owner.post("/api/admin/products", item(["R100226120200042020"]));
    expect(refused.status).toBe(400);
    expect(refused.json).toMatchObject({
      error: "A receipt's code can't be an item's barcode.",
      reason: "reserved",
    });
  });

  it("is for signed-in staff only", async () => {
    const h = await startHub();
    hubs.push(h);
    const stranger = browser(h.url);
    expect((await stranger.post("/api/admin/products/next-code")).status).toBe(401);
    expect((await stranger.post("/api/admin/display/pairing", { registerId: "x" })).status).toBe(
      401,
    );
  });
});

/** The outlet's stock settings and who may manage stock in the back office (ADR 0040). */
import { describe, expect, it } from "vitest";
import { browser } from "./backoffice.testkit";
import { shop } from "./stock.testkit";

describe("stock settings and roles", () => {
  it("saves warnOutOfStock and stockRole, and only an owner changes who manages stock", async () => {
    const { h, owner, product } = await shop();
    const tee = await product("T-shirt", { trackStock: true });
    const outlet = (await owner.get("/api/admin/outlet")).json.outlet;
    expect(outlet).toMatchObject({ warnOutOfStock: true, stockRole: "manager" });

    const added = await owner.post("/api/admin/staff", {
      name: "Mei",
      role: "manager",
      pin: "4321",
    });
    const mei = added.json.staff.find((member: { name: string }) => member.name === "Mei");
    await owner.put(`/api/admin/staff/${mei.id}/access`, {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    const manager = browser(h.url);
    await manager.post("/api/session", {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    const receive = { lines: [{ productId: tee, quantity: 1000 }] };
    expect((await manager.post("/api/admin/stock/receive", receive)).status).toBe(200);

    // A manager may turn the warning off, but not take stock away from managers.
    const off = await manager.patch("/api/admin/outlet", { warnOutOfStock: false });
    expect(off.status, JSON.stringify(off.json)).toBe(200);
    expect(off.json.outlet.warnOutOfStock).toBe(false);
    expect((await manager.patch("/api/admin/outlet", { stockRole: "owner" })).status).toBe(403);
    // Saving the whole form with the role unchanged is fine.
    expect((await manager.patch("/api/admin/outlet", { stockRole: "manager" })).status).toBe(200);

    const owners = await owner.patch("/api/admin/outlet", { stockRole: "owner" });
    expect(owners.status).toBe(200);
    expect(owners.json.outlet.stockRole).toBe("owner");
    expect((await owner.patch("/api/admin/outlet", { stockRole: "boss" })).status).toBe(400);

    const refused = await manager.post("/api/admin/stock/receive", receive);
    expect(refused.status).toBe(403);
    expect((await manager.patch("/api/admin/outlet", { stockRole: "manager" })).status).toBe(403);
    // Managers still read the stock page, costs and values included (ADR 0040).
    expect((await manager.get("/api/admin/stock")).status).toBe(200);
    expect((await owner.post("/api/admin/stock/receive", receive)).status).toBe(200);
  });

  it("keeps the product import's stock column to those who may count (stockRole owner)", async () => {
    const { h, owner, product } = await shop();
    const tee = await product("T-shirt", { trackStock: true });
    await owner.patch("/api/admin/outlet", { stockRole: "owner" });
    const added = await owner.post("/api/admin/staff", {
      name: "Mei",
      role: "manager",
      pin: "4321",
    });
    const mei = added.json.staff.find((member: { name: string }) => member.name === "Mei");
    await owner.put(`/api/admin/staff/${mei.id}/access`, {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    const manager = browser(h.url);
    await manager.post("/api/session", {
      email: "mei@example.my",
      password: "teh-tarik-kurang-manis",
    });
    const level = async () =>
      (await owner.get("/api/admin/stock")).json.rows.find(
        (row: { productId: string }) => row.productId === tee,
      )?.onHand;
    const csv = `id,name,price,stock\n${tee},T-shirt,25.00,40\n`;
    const preview = await manager.post("/api/admin/products/import/preview", { csv });
    expect(preview.status).toBe(200);
    const refused = await manager.post("/api/admin/products/import", {
      csv,
      fingerprint: preview.json.fingerprint,
    });
    expect(refused.status).toBe(403);
    expect(await level()).toBe(0);
    // The owner's import counts as before.
    const ownPreview = await owner.post("/api/admin/products/import/preview", { csv });
    const saved = await owner.post("/api/admin/products/import", {
      csv,
      fingerprint: ownPreview.json.fingerprint,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json.stockCounted).toBe(1);
    expect(await level()).toBe(40_000);
  });
});

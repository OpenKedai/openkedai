import { sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { createStaff, findStaffByPin, loadCatalog, type Product } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { loadPosContext, scopeOf } from "./context";
import { setUp } from "./setup";
import { currentShift, openShift } from "./shifts";

/**
 * A set-up shop on an in-memory database for the till features' tests (ADR 0041, ADR 0042): the
 * owner signed in, a shift open, the sample goods (retail) or menu, and a clock the test moves.
 */
export async function startShop(kind: "retail" | "restaurant" = "retail") {
  const open = await openDatabase(":memory:");
  await setUp(open.db, malaysia, {
    outletName: "Kedai Runcit Ah Seng",
    ownerName: "Ah Seng",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: true,
    kind,
  });
  const clock = { now: new Date("2026-12-02T06:00:00Z") };
  const ctx = await loadPosContext(open.db, open.events, malaysia, () => clock.now);
  if (!ctx) throw new Error("not set up");
  const owner = await findStaffByPin(open.db, scopeOf(ctx), "1234");
  if (!owner) throw new Error("no owner");
  if (!(await currentShift(ctx))) await openShift(ctx, owner.id, sen(20000));
  const catalog = () => loadCatalog(ctx.db, scopeOf(ctx));
  return {
    open,
    ctx,
    clock,
    owner,
    catalog,
    async product(name: string): Promise<Product> {
      const found = (await catalog()).products.find((p) => p.name === name);
      if (!found) throw new Error(`no ${name}`);
      return found;
    },
    async staff(role: "cashier" | "manager") {
      const pin = role === "cashier" ? "5555" : "6666";
      return createStaff(ctx.db, scopeOf(ctx), { name: role, role, pin });
    },
    close: () => open.close(),
  };
}

export type Shop = Awaited<ReturnType<typeof startShop>>;

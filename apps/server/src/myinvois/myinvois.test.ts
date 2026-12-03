import { salesReport, sen } from "@openkedai/core";
import { getOutlet } from "@openkedai/db";
import { createEventFactory } from "@openkedai/events";
import { myInvoisEmulator } from "@openkedai/myinvois";
import { afterEach, describe, expect, it } from "vitest";
import { browser, wizard } from "../backoffice/backoffice.testkit";
import { ordersIn } from "../backoffice/reports";
import { startHub } from "../hub/hub.testkit";
import { checkDefinition } from "../plugins/definition";
import { setUpPlugin } from "../plugins/registry";
import { builtInMyInvoisPlugin, myInvoisPlugin } from "./index";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
afterEach(async () => {
  for (const hub of hubs.splice(0)) await hub.app.close();
});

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

/** A hub with the plugin, the emulator as MyInvois, and the clock on 3 November 2026. */
async function shop() {
  let clock = new Date("2026-11-03T02:00:00Z");
  const emulator = myInvoisEmulator({ now: () => clock.getTime() });
  // The real plugin, as the server builds it, but talking to the emulator.
  const plugin = myInvoisPlugin({
    environment: "sandbox",
    fetch: emulator.fetch,
    now: () => clock,
    shopOf: (tenantId) => ({
      outlet: async () => {
        const tenant = await h.tenants.get(tenantId);
        return tenant && getOutlet(tenant.db, tenant.outletId);
      },
      orders: async (period) => {
        const tenant = await h.tenants.get(tenantId);
        return tenant ? ordersIn(tenant, period) : [];
      },
    }),
  });
  const h = await startHub(undefined, 0, [plugin]);
  hubs.push(h);
  const owner = browser(h.url);
  expect((await owner.post("/api/setup", wizard())).status).toBe(200);
  await owner.patch("/api/admin/outlet", { phone: "03-1234 5678" });
  const [tenant] = await h.tenants.list();
  if (!tenant) throw new Error("No shop");
  const runtime = await setUpPlugin(plugin);
  const job = runtime.jobs[0];
  const run = async () => {
    const ctx = h.kernel.context(tenant.id, "myinvois");
    if (!job || !ctx) throw new Error(`Plugin not running: ${JSON.stringify(h.kernel.status())}`);
    await job.run(ctx);
  };
  return {
    h,
    owner,
    tenant,
    emulator,
    run,
    setClock: (at: string) => {
      clock = new Date(at);
    },
  };
}

/** Cash sales on a device, closed at the given times, with 5-sen rounding. */
async function sell(
  tenant: { id: string; outletId: string; events: { append(e: never[]): Promise<unknown> } },
  times: string[],
) {
  let seq = 0;
  let at = new Date();
  const create = createEventFactory({
    tenantId: tenant.id,
    outletId: tenant.outletId,
    deviceId: "dev-1",
    nextDeviceSeq: () => ++seq,
    now: () => at,
  });
  let count = 0;
  for (const time of times) {
    count += 1;
    at = new Date(time);
    const meta = { staffId: "staff-1", orderId: `o${count}` };
    const events = [
      create(
        "order.opened",
        {
          channel: "dine_in",
          pricing: "exclusive",
          serviceChargeBasisPoints: 1000,
          serviceChargeBase: "before_tax",
        },
        meta,
      ),
      create(
        "order.item_added",
        {
          lineId: "l1",
          productId: "p1",
          name: "Nasi lemak",
          unitPrice: sen(1290 + count),
          quantity: 1,
          modifiers: [],
          tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
          serviceCharge: true,
        },
        meta,
      ),
      create(
        "order.payment_recorded",
        {
          paymentId: `p${count}`,
          method: "cash",
          amount: sen(1500),
          rounding: sen(count % 2 ? 2 : -1),
        },
        meta,
      ),
      create("order.closed", { receiptNumber: `KL1-T1-${String(count).padStart(4, "0")}` }, meta),
    ];
    await tenant.events.append(events as never[]);
  }
}

describe("the myinvois plugin on a hub", () => {
  it("sends last month's consolidated e-invoice once set up, and follows it to valid", async () => {
    const { h, owner, tenant, emulator, run } = await shop();
    await sell(tenant as never, [
      "2026-10-01T04:00:00Z",
      "2026-10-01T05:00:00Z",
      "2026-10-15T04:00:00Z",
      "2026-11-01T04:00:00Z",
    ]);

    // Nothing happens without keys, then without the business details.
    await run();
    expect(emulator.documents()).toEqual([]);
    h.kernel.saveSettings(tenant.id, "myinvois", {
      client_id: emulator.clientId,
      client_secret: emulator.clientSecret,
    });
    await run();
    expect(emulator.documents()).toEqual([]);
    expect((await owner.get("/api/ext/myinvois/status")).json).toMatchObject({
      configured: true,
      due: { month: "2026-10", state: "not sent" },
      blocker: { reason: "profile" },
    });

    expect((await owner.put("/api/admin/business", profile)).status).toBe(200);
    await run();
    const [sent] = emulator.documents();
    expect(sent?.codeNumber).toMatch(/-CON-202610-1$/);
    expect((await owner.get("/api/ext/myinvois/status")).json).toMatchObject({
      due: { month: "2026-10", state: "checking" },
      blocker: null,
    });

    // The document carries exactly October's sales, as the hub's own report counts them.
    const period = { from: "2026-10-01", to: "2026-10-31" };
    const report = salesReport(await ordersIn(tenant as never, period), period);
    type Node = Record<string, { _: number }[]>;
    const invoice = ((sent?.json ?? { Invoice: [] }) as { Invoice: Node[] }).Invoice[0] ?? {};
    const totals = ((invoice.LegalMonetaryTotal ?? []) as unknown as Node[])[0] ?? {};
    expect(Math.round((totals.TaxInclusiveAmount?.[0]?._ ?? 0) * 100)).toBe(report.sales.total);
    expect(Math.round((totals.PayableRoundingAmount?.[0]?._ ?? 0) * 100)).toBe(report.rounding);
    expect(invoice.InvoiceLine).toHaveLength(2);

    // MyInvois is still checking it on the next run, and has finished by the one after.
    await run();
    expect((await owner.get("/api/ext/myinvois/status")).json.due.state).toBe("checking");
    await run();
    const status = (await owner.get("/api/ext/myinvois/status")).json;
    expect(status.due.state).toBe("valid");
    expect(status.months[0].documents[0]).toMatchObject({ status: "Valid", receipts: 3 });
    // Nothing is sent twice.
    await run();
    expect(emulator.documents()).toHaveLength(1);
  });

  it("waits for its day and for a busy MyInvois, and lets the owner send a month again", async () => {
    const { h, owner, tenant, emulator, run, setClock } = await shop();
    await sell(tenant as never, ["2026-10-02T04:00:00Z"]);
    h.kernel.saveSettings(tenant.id, "myinvois", {
      client_id: emulator.clientId,
      client_secret: emulator.clientSecret,
      send_day: 5,
    });
    // A TIN that isn't the one the MyInvois account belongs to.
    await owner.put("/api/admin/business", { ...profile, tin: "C99999999990" });
    await run();
    expect(emulator.documents()).toEqual([]);

    // MyInvois is busy: the run waits as long as it asks.
    setClock("2026-11-05T02:00:00Z");
    emulator.busyNext(120);
    await run();
    expect((await owner.get("/api/ext/myinvois/status")).json.blocker).toMatchObject({
      reason: "busy",
    });
    setClock("2026-11-05T02:01:00Z");
    await run();
    expect((await owner.get("/api/ext/myinvois/status")).json.due.state).toBe("not sent");
    setClock("2026-11-05T02:03:00Z");
    await run();
    const refused = (await owner.get("/api/ext/myinvois/status")).json;
    expect(refused.due.state).toBe("problem");
    expect(refused.months[0].documents[0]).toMatchObject({
      status: "Rejected",
      problems: ["The supplier's TIN isn't the taxpayer's who signed in"],
    });
    // A month with a problem waits for the owner.
    await run();
    expect((await owner.get("/api/ext/myinvois/status")).json.months[0].documents).toHaveLength(1);

    await owner.put("/api/admin/business", profile);
    const again = await owner.post("/api/ext/myinvois/send", { month: "2026-10" });
    expect(again.json).toEqual({ sent: 1 });
    const [document] = emulator.documents();
    expect(document?.codeNumber).toMatch(/-CON-202610-1-2$/);
    expect((await owner.post("/api/ext/myinvois/send", { month: "2026-10" })).status).toBe(409);
    expect((await owner.post("/api/ext/myinvois/send", { month: "2026-11" })).status).toBe(400);
    expect((await owner.post("/api/ext/myinvois/send", { month: "Oct" })).status).toBe(400);
    expect((await owner.post("/api/ext/myinvois/send", { month: "2026-09" })).json).toEqual({
      sent: 0,
    });
  });

  it("is left out when the hub turns MyInvois off", () => {
    expect(
      builtInMyInvoisPlugin(
        { myInvois: { enabled: false, environment: "production" } },
        {} as never,
      ),
    ).toEqual([]);
    expect(
      builtInMyInvoisPlugin(
        { myInvois: { enabled: true, environment: "production" } },
        {} as never,
      ).map((p) => p.id),
    ).toEqual(["myinvois"]);
  });
});

describe("the myinvois plugin's definition", () => {
  it("passes the checks every plugin must pass, and registers its job and routes", async () => {
    // A built-in plugin that failed them would be left out of the server without a word.
    const [plugin] = builtInMyInvoisPlugin(
      { myInvois: { enabled: true, environment: "production" } },
      {} as never,
    );
    if (!plugin) throw new Error("No plugin");
    expect(checkDefinition(plugin)).toEqual({ definition: plugin });
    const runtime = await setUpPlugin(plugin);
    expect(runtime.jobs.map((job) => job.id)).toEqual(["send"]);
    expect(runtime.routes.map((route) => `${route.method} ${route.path}`)).toEqual([
      "GET /status",
      "POST /send",
    ]);
  });
});

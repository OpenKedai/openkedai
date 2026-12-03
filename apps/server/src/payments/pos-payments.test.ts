import { join } from "node:path";
import { sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterEach, expect, it } from "vitest";
// The POS app's own payment code (plain TypeScript), as the stress test's devices use it.
import { loadPosContext, type PosContext, scopeOf } from "../../../pos/src/pos/context";
import { defaultClient, moveShopToHub } from "../../../pos/src/pos/hub";
import { addItem, getOrder, openOrder } from "../../../pos/src/pos/orders";
import {
  checkPayment,
  hubDriver,
  recoverPayments,
  startPayment,
  unsettledPayments,
} from "../../../pos/src/pos/payments";
import { setUp } from "../../../pos/src/pos/setup";
import { openShift } from "../../../pos/src/pos/shifts";
import { SETUP_CODE, startHub } from "../hub/hub.testkit";
import { tempDir } from "../plugins/kernel.testkit";
import { stripePlugin } from "./stripe";
import { STRIPE_DECLINED_CARD, stripeEmulator } from "./stripe-emulator";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

async function device(file: string) {
  const open: OpenDatabase = await openDatabase(file);
  const ctx = (await loadPosContext(open.db, open.events, malaysia)) as PosContext;
  return { open, ctx };
}

it("takes a card payment on a Stripe reader from the POS, and recovers it after the app dies (M12)", async () => {
  const stripe = stripeEmulator();
  const hub = await startHub(tempDir(), 0, [
    stripePlugin({ apiUrl: "https://stripe.emulator", fetch: stripe.fetch }),
  ]);
  cleanup.push(() => hub.app.close());

  // A single-device shop moves to the hub, then the owner switches the reader on.
  const file = join(tempDir(), "counter.sqlite");
  const setup = await openDatabase(file);
  await setUp(setup.db, malaysia, {
    outletName: "Kedai",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: null,
    sampleMenu: true,
  });
  setup.close();
  let counter = await device(file);
  cleanup.push(() => counter.open.close());
  const connection = await moveShopToHub(counter.ctx, { address: hub.url, setupCode: SETUP_CODE });
  hub.kernel.saveSettings(counter.ctx.tenantId, "stripe", {
    enabled: true,
    secret_key: stripe.key,
    reader_id: "tmr_emulator",
  });
  const driver = hubDriver(defaultClient(connection.url, connection.token));
  const reader = (await defaultClient(connection.url, connection.token).extras()).tenders.find(
    (tender) => tender.integrated,
  );
  if (!reader) throw new Error("no reader");
  const staffId = (await findStaffByPin(counter.ctx.db, scopeOf(counter.ctx), "1234"))?.id ?? "";
  await openShift(counter.ctx, staffId, sen(0));

  const sale = async () => {
    const catalog = await loadCatalog(counter.ctx.db, scopeOf(counter.ctx));
    const product = catalog.products[0];
    if (!product) throw new Error("no product");
    const order = await openOrder(counter.ctx, staffId, { channel: "takeaway" });
    await addItem(counter.ctx, staffId, order.id, { product, modifiers: [], quantity: 1 });
    return order.id;
  };
  const tender = { ...reader, name: "Card reader" };

  // A declined card first: nothing recorded.
  const first = await sale();
  const declined = await startPayment(counter.ctx, driver, staffId, first, tender);
  stripe.present("tmr_emulator", STRIPE_DECLINED_CARD);
  expect((await checkPayment(counter.ctx, driver, declined.attempt.id)).attempt.state).toBe(
    "declined",
  );
  expect((await getOrder(counter.ctx, first)).payments).toEqual([]);

  // Then a good card, but the app is killed while the customer taps.
  const started = await startPayment(counter.ctx, driver, staffId, first, tender);
  stripe.present("tmr_emulator");
  counter.open.close();
  counter = await device(file);
  expect((await unsettledPayments(counter.ctx)).map((a) => a.id)).toEqual([started.attempt.id]);
  const recovered = await recoverPayments(counter.ctx, driver);
  expect(recovered.map((view) => view.attempt.state)).toEqual(["recorded"]);
  const paid = await getOrder(counter.ctx, first);
  expect(paid.status).toBe("closed");
  expect(paid.payments).toEqual([
    expect.objectContaining({
      paymentId: started.attempt.id,
      method: "card",
      authCode: expect.any(String),
      last4: "4242",
      provider: { id: "stripe", ref: expect.stringMatching(/^pi_/), terminalId: "tmr_emulator" },
    }),
  ]);
  // Exactly one charge, and one payment.
  expect(stripe.intents().filter((intent) => intent.status === "succeeded")).toHaveLength(1);
  expect(await recoverPayments(counter.ctx, driver)).toEqual([]);

  // The hub takes the order's events, card details included (its schemas are strict).
  const office = defaultClient(connection.url, connection.token);
  const pushed = await office.pushEvents(await counter.ctx.events.forOrder(first));
  expect(pushed.rejected).toEqual([]);
  expect(pushed.inserted).toBeGreaterThan(0);
}, 30_000);

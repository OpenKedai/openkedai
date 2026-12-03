/** A weighed line on the printed receipt and kitchen ticket (ADR 0039), through the POS. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog, savePrinter, saveProduct } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { describe as decode, PROFILE_58MM } from "@openkedai/escpos";
import { createTranslator } from "@openkedai/i18n";
import type { PrinterConnection, PrinterTransport } from "@openkedai/printer";
import { afterAll, afterEach, expect, it } from "vitest";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { addItem, openOrder, pay } from "./orders";
import { createPrintQueue, type Printing, printReceipt, sendToKitchen } from "./printing";
import { setUp } from "./setup";
import { openShift } from "./shifts";

const dir = mkdtempSync(join(tmpdir(), "openkedai-weighed-print-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

class FakeTransport implements PrinterTransport {
  jobs: { host: string; text: string }[] = [];
  supports(kind: PrinterConnection["kind"]) {
    return kind === "network";
  }
  async send(connection: PrinterConnection, bytes: Uint8Array) {
    this.jobs.push({
      host: connection.kind === "network" ? connection.host : "",
      text: decode(bytes),
    });
  }
}

let open: OpenDatabase | undefined;
afterEach(() => open?.close());

it("prints the weight and price per kg under a weighed line, and the weight on the ticket", async () => {
  open = await openDatabase(join(dir, "print.sqlite"));
  await setUp(open.db, malaysia, {
    outletName: "Restoran Ikan Bakar",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: false,
  });
  const ctx = (await loadPosContext(open.db, open.events, malaysia)) as PosContext;
  const staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  await openShift(ctx, staffId, sen(20000));
  const transport = new FakeTransport();
  const printing: Printing = { queue: createPrintQueue(ctx, transport), t: createTranslator("en") };
  const device = { ...scopeOf(ctx), deviceId: ctx.deviceId };
  for (const [name, host, role] of [
    ["Counter", "10.0.0.10", "receipt"],
    ["Kitchen", "10.0.0.11", "kitchen"],
  ] as const) {
    await savePrinter(ctx.db, device, {
      name,
      connection: { kind: "network", host, port: 9100 },
      profile: PROFILE_58MM,
      roles: [role],
      enabled: true,
    });
  }
  await saveProduct(ctx.db, scopeOf(ctx), {
    categoryId: null,
    name: "Ikan siakap",
    price: 6800,
    taxCode: "SR6",
    serviceCharge: true,
    sendToKitchen: true,
    unit: "kg",
  });
  const [fish] = (await loadCatalog(ctx.db, scopeOf(ctx))).products;
  if (!fish) throw new Error("no fish");
  const order = await openOrder(ctx, staffId, { channel: "dine_in", tableNumber: "4" });
  await addItem(ctx, staffId, order.id, { product: fish, modifiers: [], quantity: 850 });
  expect(await sendToKitchen(ctx, printing, staffId, order.id)).toBe(1);
  await pay(ctx, staffId, order.id, { method: "card" });
  expect(await printReceipt(ctx, printing, order.id)).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  await printing.queue.idle();

  const kitchen = transport.jobs.find((job) => job.host === "10.0.0.11")?.text ?? "";
  expect(kitchen).toContain("0.850 kg Ikan siakap");
  expect(kitchen).not.toContain("850 x");
  const receipt = transport.jobs.find((job) => job.host === "10.0.0.10")?.text ?? "";
  expect(receipt).toMatch(/Ikan siakap +57.80\n {2}0.850 kg x RM68.00\/kg\n/);
  // 57.80 + 10% service charge 5.78 + SST 6% 3.47.
  expect(receipt).toContain("RM67.05");
});

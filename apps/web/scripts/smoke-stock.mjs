import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monotonicFactory } from "ulid";

/**
 * Stock in the back office smoke test (ADR 0040), after the shop sells goods: a T-shirt gets three
 * variants (one moved up), one variant and Milo start tracking stock with a count and a cost; Milo
 * is received with a cost; a till sells three through the real routes and refunds one back on the
 * shelf, and the level follows; Milo's history; a count in the browser; a stock take file with
 * errors, then fixed, previewed and saved; the low filter, the value total, an adjustment below
 * zero, both exports, the stock settings; who sees costs (an owner and a manager). The key pages
 * are shot at 1280 px (laptop and dark runs) or 375 px (phone), and in Malay on the phone.
 */
export async function stockFlow({ page, nav, shot, problems, width, height, device, call }) {
  const dialog = page.getByRole("dialog");
  const narrow = width < 1024;
  await page.setViewportSize({ width: narrow ? 375 : 1280, height });
  const menu = () => page.evaluate(async () => (await fetch("/api/admin/menu")).json());
  const productNamed = async (name) => (await menu()).products.find((p) => p.name === name);
  const openItem = async (name) => {
    await page.getByLabel("Search items").fill(name);
    await page.getByRole("button", { name, exact: true }).click();
    await dialog.waitFor();
  };

  // A T-shirt with three variants: L moves up above M.
  await nav("Menu");
  await page.getByRole("button", { name: "Add item" }).click();
  await dialog.getByLabel("Name").fill("T-shirt");
  await dialog.getByRole("textbox", { name: /^Price/ }).fill("25.00");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  await openItem("T-shirt");
  await dialog.getByRole("button", { name: "Make variants" }).click();
  await dialog.getByRole("heading", { name: "Make variants of T-shirt" }).waitFor();
  const variants = [
    ["S", "", "TEE-S"],
    ["M", "27.00", "TEE-M"],
    ["L", "", ""],
  ];
  for (const [index, [label, price, sku]] of variants.entries()) {
    await dialog.getByLabel(`Label of variant ${index + 1}`).fill(label);
    if (price) await dialog.getByLabel(`Price of variant ${index + 1}`).fill(price);
    if (sku) await dialog.getByLabel(`SKU of variant ${index + 1}`).fill(sku);
  }
  await shot("70-make-variants", { fullPage: false });
  await dialog.getByRole("button", { name: "Make 3 variants" }).click();
  // Back on the T-shirt's form, which now lists its variants.
  await dialog.getByRole("button", { name: "Move T-shirt L up" }).click();
  await page
    .waitForFunction(
      async () => {
        const data = await (await fetch("/api/admin/menu")).json();
        const order = data.products
          .filter((p) => p.variantLabel && p.name.startsWith("T-shirt "))
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((p) => p.variantLabel)
          .join(",");
        return order === "S,L,M";
      },
      null,
      { timeout: 5000, polling: 250 },
    )
    .catch(() => problems.push("moving a variant up didn't reorder them"));
  await dialog.getByText("At the till this item opens a choice", { exact: false }).waitFor();
  await shot("71-product-variants", { fullPage: false });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByLabel("Search items").fill("T-shirt");
  await page.getByText("3 variants", { exact: true }).waitFor();
  const rowsShown = await page.locator("tbody tr").count();
  if (rowsShown !== 4) problems.push(`menu shows ${rowsShown} rows for a T-shirt and 3 variants`);
  if ((await page.locator("tbody tr[data-variant]").count()) !== 3)
    problems.push("variants not shown under their parent");

  // Tracking switched on with a count, a low level and a cost.
  const track = async (name, count, low, cost) => {
    await openItem(name);
    await dialog.getByLabel("Track stock").check();
    await dialog.getByRole("textbox", { name: /^How many do you have now/ }).fill(count);
    await dialog.getByRole("textbox", { name: /^Low stock level/ }).fill(low);
    if (cost) await dialog.getByRole("textbox", { name: /^Cost/ }).fill(cost);
  };
  await track("T-shirt M", "4", "5", "12.50");
  await shot("72-product-track", { fullPage: false });
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  await track("Milo Tin 1kg", "10", "6", "");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  await track("Prawns", "2.5", "1", "");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByLabel("Search items").fill("");
  await page.getByLabel("Search items").fill("Prawns");
  await page.locator("tbody").getByText("2.500 kg").locator("visible=true").first().waitFor();
  await page.getByLabel("Search items").fill("");

  const onHand = (name) =>
    page.getByTestId("stock-row").filter({ hasText: name }).first().getByTestId("on-hand");
  const expectOnHand = async (name, text) => {
    await onHand(name)
      .filter({ hasText: text })
      .waitFor({ timeout: 5000 })
      .catch(async () => {
        problems.push(`${name} on hand ${await onHand(name).textContent()}, not ${text}`);
      });
  };

  // The Stock page.
  await nav("Stock");
  await page.getByRole("heading", { name: "Stock", exact: true }).waitFor();
  await expectOnHand("Milo Tin 1kg", "10");
  await expectOnHand("Prawns", "2.500 kg");
  await shot("73-stock");

  // Receiving Milo with a cost and a supplier, found by its SKU as a scanner types it.
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await dialog.getByLabel("Add an item").fill("MILO-1KG");
  await dialog.getByLabel("Add an item").press("Enter");
  await dialog.getByLabel("Quantity", { exact: true }).fill("24");
  await dialog.getByLabel("Cost each (RM)").fill("14.20");
  await dialog.getByLabel("Supplier (optional)").fill("Kedai Borong Ah Seng");
  await dialog.getByLabel("Invoice or delivery order number (optional)").fill("INV-77");
  await shot("74-receive", { fullPage: false });
  await dialog.getByRole("button", { name: "Receive", exact: true }).click();
  await page.getByText("Received 1 item.").waitFor();
  await expectOnHand("Milo Tin 1kg", "34");

  // A till sells three and refunds one back on the shelf: the level follows.
  const milo = await productNamed("Milo Tin 1kg");
  const pushed = await call(
    "POST",
    "/api/events",
    { events: miloSale(device, milo.id) },
    device.deviceToken,
  );
  if (pushed.inserted !== 5) problems.push(`sale not stored: ${JSON.stringify(pushed.rejected)}`);
  await page.reload();
  await expectOnHand("Milo Tin 1kg", "32");

  // Milo's history: received, counted when tracking was switched on, sold, refunded.
  await page
    .getByTestId("stock-row")
    .filter({ hasText: "Milo Tin 1kg" })
    .getByRole("button")
    .click();
  await dialog.getByRole("heading", { name: "Milo Tin 1kg: history" }).waitFor();
  await dialog.getByText("Counted 10, expected 0").waitFor();
  for (const words of [
    "Refund, back on the shelf",
    "Sold",
    "From Kedai Borong Ah Seng",
    "Counted 10, expected 0",
    "When tracking was switched on",
    "Receipt K1-T2-0951",
  ]) {
    if ((await dialog.getByText(words, { exact: false }).count()) === 0)
      problems.push(`history doesn't say "${words}"`);
  }
  await shot("75-history", { fullPage: false });

  // A count in the browser, from the item's history.
  await dialog.getByRole("button", { name: "Count", exact: true }).click();
  await dialog.getByLabel("Counted (Milo Tin 1kg)").fill("30");
  await dialog.getByText("−2", { exact: true }).waitFor();
  await shot("76-count", { fullPage: false });
  await dialog.getByRole("button", { name: "Save 1 count" }).click();
  await page.getByText("Counted 1 item.").waitFor();
  await expectOnHand("Milo Tin 1kg", "30");

  // A stock take from a file: errors first, then the fixed file's differences, saved.
  const dir = mkdtempSync(join(tmpdir(), "openkedai-take-"));
  const bad = join(dir, "count-bad.csv");
  const good = join(dir, "count.csv");
  writeFileSync(
    bad,
    "sku,name,counted\r\nMILO-1KG,Milo,28\r\nNOPE-1,Gone,3\r\nTEE-M,T-shirt M,x\r\n",
  );
  writeFileSync(good, "sku,name,counted\r\nMILO-1KG,Milo,28\r\nTEE-M,T-shirt M,3\r\n");
  await page.getByRole("link", { name: "Stock take from a file" }).click();
  await page.getByRole("heading", { name: "Stock take from a file" }).waitFor();
  await page.getByTestId("take-file").setInputFiles(bad);
  await page.getByText("2 with errors").waitFor();
  for (const words of ["No item has this id, SKU or barcode", "isn't a count"]) {
    if ((await page.getByText(words, { exact: false }).count()) === 0)
      problems.push(`stock take preview doesn't say "${words}"`);
  }
  if ((await page.getByRole("button", { name: /^Save \d+ counts?$/ }).count()) > 0)
    problems.push("a stock take with errors could be saved");
  await shot("77-take-errors");
  await page.getByTestId("take-file").setInputFiles(good);
  await page.getByText("2 differ").waitFor();
  await shot("78-take-preview");
  await page.getByLabel("Note (optional)").fill("Month-end count");
  await page.getByRole("button", { name: "Save 2 counts" }).click();
  await page.getByText("Saved 2 counts.", { exact: false }).waitFor();
  rmSync(dir, { recursive: true, force: true });
  await page.getByRole("link", { name: "Back to stock" }).click();
  await expectOnHand("Milo Tin 1kg", "28");

  // Low: T-shirt M (3, low at 5). The value: Milo 28 × RM14.20 + T-shirt M 3 × RM12.50.
  const totals = page.getByTestId("stock-totals");
  await totals
    .getByText("RM435.10", { exact: true })
    .waitFor({ timeout: 5000 })
    .catch(async () => {
      problems.push(`stock value shows ${(await totals.textContent())?.trim()}`);
    });
  // Prawns has no cost (and, after the Loyverse import, Nasi Lemak).
  if ((await totals.getByText(/items? (has|have) no cost/).count()) === 0)
    problems.push("the value doesn't say Prawns has no cost");
  await page.getByRole("tab", { name: "Low", exact: true }).click();
  await page
    .waitForFunction(
      () => document.querySelectorAll("[data-testid=stock-row]").length === 1,
      null,
      {
        timeout: 5000,
      },
    )
    .catch(() => problems.push("the low filter doesn't show only T-shirt M"));
  await expectOnHand("T-shirt", "3");
  await shot("79-stock-low");

  // An adjustment takes T-shirt M below zero: shown plainly, and under Below zero.
  await page.getByRole("tab", { name: "All" }).click();
  await page.getByRole("button", { name: "Adjust", exact: true }).click();
  await dialog.getByLabel("Reason").selectOption("damaged");
  await dialog.getByLabel("Add an item").fill("TEE-M");
  await dialog.getByLabel("Add an item").press("Enter");
  await dialog.getByLabel("Amount").fill("5");
  await dialog.getByLabel("Note (optional)").fill("Ink stain");
  await shot("80-adjust", { fullPage: false });
  await dialog.getByRole("button", { name: "Save adjustment" }).click();
  await page.getByText("Adjusted 1 item.").waitFor();
  await page.getByRole("tab", { name: "Below zero" }).click();
  await expectOnHand("T-shirt", "−2");
  await page.getByRole("tab", { name: "All" }).click();
  await expectOnHand("Milo Tin 1kg", "28");
  await shot("81-stock-value");

  // Both exports.
  const exports = await page.evaluate(async () => {
    const levels = await (await fetch("/api/admin/stock/export.csv")).text();
    const day = new Date().toLocaleDateString("en-CA");
    const moves = await (
      await fetch(`/api/admin/stock/movements.csv?from=2020-01-01&to=${day}`)
    ).text();
    return { levels, moves };
  });
  if (!/MILO-1KG,,28,6,ok,14\.20,397\.60/.test(exports.levels.replaceAll('"', "")))
    problems.push(`stock export: ${exports.levels.split("\r\n").slice(0, 3).join(" | ")}`);
  if (!exports.moves.includes("Ink stain") || !exports.moves.includes("Month-end count"))
    problems.push("movements export lacks the adjustment's and the take's notes");
  await page.getByRole("button", { name: "Export movements" }).click();
  await dialog.getByRole("link", { name: "Download CSV" }).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Shop settings: the warning off, saved.
  await nav("Shop settings");
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Stock" }) });
  await card.getByLabel("Warn when an item out of stock is sold").uncheck();
  await card.scrollIntoViewIfNeeded();
  await shot("82-settings-stock", { fullPage: false });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  const { outlet } = await page.evaluate(async () => (await fetch("/api/admin/outlet")).json());
  if (outlet.warnOutOfStock !== false || outlet.stockRole !== "manager")
    problems.push(`stock settings saved as ${outlet.warnOutOfStock}, ${outlet.stockRole}`);

  // In Malay on the phone: the stock page.
  if (narrow) {
    await nav("Account");
    await page.getByLabel("Language").selectOption("ms");
    await page.getByRole("heading", { name: "Akaun" }).waitFor();
    await nav("Stok", "Menu");
    await page.getByRole("heading", { name: "Stok", exact: true }).waitFor();
    await page.getByText("Nilai stok").waitFor();
    await shot("83-ms-stock");
    await nav("Akaun", "Menu");
    await page.getByLabel("Bahasa").selectOption("en");
    await page.getByRole("heading", { name: "Account" }).waitFor();
  } else {
    await managerSeesCosts(page, problems);
  }
  await page.setViewportSize({ width, height });
}

/** A manager signed in sees the same costs and value as the owner (ADR 0040). */
async function managerSeesCosts(page, problems) {
  const owner = await page.evaluate(async () => {
    const headers = { "content-type": "application/json", "x-openkedai-api": "2" };
    const added = await (
      await fetch("/api/admin/staff", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Mei", role: "manager", pin: "4321" }),
      })
    ).json();
    const mei = added.staff.find((member) => member.name === "Mei");
    await fetch(`/api/admin/staff/${mei.id}/access`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ email: "mei@example.my", password: "teh-tarik-kurang-manis" }),
    });
    return (await (await fetch("/api/admin/stock")).json()).totals;
  });
  const context = await page.context().browser().newContext();
  const other = await context.newPage();
  await other.goto(new URL("/sign-in", page.url()).href);
  const manager = await other.evaluate(async () => {
    const headers = { "content-type": "application/json", "x-openkedai-api": "2" };
    await fetch("/api/session", {
      method: "POST",
      headers,
      body: JSON.stringify({ email: "mei@example.my", password: "teh-tarik-kurang-manis" }),
    });
    const stock = await (await fetch("/api/admin/stock")).json();
    const menu = await (await fetch("/api/admin/menu")).json();
    return {
      totals: stock.totals,
      cost: menu.products.find((p) => p.name === "Milo Tin 1kg")?.cost,
    };
  });
  await context.close();
  if (manager.totals?.value !== owner.value || manager.cost !== 1420)
    problems.push(`a manager sees value ${manager.totals?.value} and cost ${manager.cost}`);
}

/** Three Milo tins sold at a till (retail, prices with tax), then one refunded back on the shelf. */
function miloSale(device, productId) {
  const ulid = monotonicFactory();
  let seq = 0;
  const orderId = `smoke-stock-${Date.now()}`;
  const event = (type, payload) => ({
    id: ulid(),
    type,
    schemaVersion: 1,
    tenantId: device.tenantId,
    outletId: device.outletId,
    deviceId: device.deviceId,
    staffId: "smoke-staff",
    orderId,
    deviceSeq: 2000 + ++seq,
    occurredAt: localTime(),
    payload,
  });
  return [
    event("order.opened", {
      channel: "retail",
      pricing: "inclusive",
      serviceChargeBasisPoints: 0,
      serviceChargeBase: "before_tax",
    }),
    event("order.item_added", {
      lineId: "s1",
      productId,
      name: "Milo Tin 1kg",
      unitPrice: 1890,
      quantity: 3,
      modifiers: [],
      tax: { code: "NT", kind: "not_taxable", rateBasisPoints: 0 },
      serviceCharge: false,
    }),
    event("order.payment_recorded", {
      paymentId: "sp1",
      method: "cash",
      amount: 5670,
      rounding: 0,
      tendered: 6000,
      change: 330,
    }),
    event("order.closed", { receiptNumber: "K1-T2-0951" }),
    event("order.refunded", {
      refundId: "sr1",
      method: "cash",
      amount: 1890,
      reason: "Dented tin",
      lines: [{ lineId: "s1", quantity: 1, net: 1890, tax: 0, serviceCharge: 0, restock: true }],
    }),
  ];
}

/** Now as a device stamps it: local time with its offset. */
function localTime() {
  const offset = -new Date().getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const local = new Date(Date.now() + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${sign}${pad(offset / 60)}:${pad(offset % 60)}`;
}

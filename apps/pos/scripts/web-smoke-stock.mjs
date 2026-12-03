/**
 * Stock at the till in the POS web smoke (ADR 0040, M16 Part B), against a real hub of its own:
 * a shop's items imported through the back office (sugar tracked at nothing on hand, a T-shirt
 * with three tracked variants), a tablet till joins; Milo gets Track stock with a count on the
 * till's product form; Receive 10 Milo and 5 red T-shirts; a sale of 2 Milo and a red T-shirt
 * chosen from its parent's tile; the price check shows the level; a refund puts the Milo back on the
 * shelf and writes the T-shirt off (everything refunded); a stock take counts Milo by three keyboard-scanner scans with
 * a sale between counting and saving; selling sugar at zero shows the notice and adds it anyway;
 * the levels on the till's Stock screen equal the back office's stock page through the hub.
 * Then the same screens at phone size in Malay and Chinese.
 * Screenshots: `.smoke/screens/stock-*`.
 *
 * Run by `web-smoke.mjs` after the server build; alone, reusing `.smoke/web` and the server build
 * from the last full run, with `node scripts/web-smoke-stock.mjs` (ports SMOKE_PORT_BASE + 10, + 11).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backOffice, joinHub, SETUP_CODE, serve } from "./web-smoke-retail.mjs";

const visible = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();
const blur = (page) => page.evaluate(() => document.activeElement?.blur?.());

/** Keys typed fast with nothing focused, then Enter: a keyboard scanner. */
async function scan(page, code) {
  await blur(page);
  await page.keyboard.type(code, { delay: 5 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(700);
}

const ITEMS = [
  "name,category,price,tax_code,sku,track_stock,low_stock,parent,variant_label",
  "Milo 1kg,Barangan,18.90,NT,MILO,no,,,",
  "Gula 1kg,Barangan,2.90,NT,GULA,yes,5,,",
  "T-shirt,Pakaian,25.00,NT,TEE,no,,,",
  "T-shirt Red / M,Pakaian,25.00,NT,TEE-R,yes,2,TEE,Red / M",
  "T-shirt Blue / M,Pakaian,25.00,NT,TEE-B,yes,2,TEE,Blue / M",
  "T-shirt Green / M,Pakaian,27.00,NT,TEE-G,yes,2,TEE,Green / M",
].join("\r\n");

/** The screen's own Back (the stack keeps earlier screens, hidden, in the page). */
const back = (page) => page.getByText("Back", { exact: true }).locator("visible=true").first();

async function toRegister(page) {
  await back(page).click();
  await visible(page, "register-search").waitFor();
}

async function openStock(page) {
  await page.getByTestId("staff-menu").click();
  await visible(page, "stock").click();
  await visible(page, "stock-receive").waitFor();
}

/** Paying the cart in cash; the first sale opens the shift. */
async function payCash(page, { openShift = false } = {}) {
  await page.getByTestId("charge").last().click();
  if (openShift) {
    await page.getByTestId("checkout-open-shift").click();
    await page.getByTestId("opening-float").fill("100");
    await page.getByTestId("open-shift").click();
    await page.getByTestId("close-shift").waitFor();
    await page.getByTestId("shift-done").click();
  }
  await page.getByText(/^Exact /).click();
  await page.getByTestId("receipt").waitFor();
}

async function flow(browser, { url, hubUrl, shots }) {
  const problems = [];
  const office = await backOffice(hubUrl);
  await office("PATCH", "/api/admin/outlet", { registerMode: "retail" });
  const preview = await office("POST", "/api/admin/products/import/preview", { csv: ITEMS });
  await office("POST", "/api/admin/products/import", {
    csv: ITEMS,
    fingerprint: preview.fingerprint,
  });

  const context = await browser.newContext({ viewport: { width: 1194, height: 834 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`till: ${error.message}`));
  // Sheets slide and fade in: let them settle before each picture.
  const shot = async (step) => {
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(shots, `stock-${step}.png`), animations: "disabled" });
  };
  try {
    await joinHub(page, url, (await office("POST", "/api/admin/pairing")).code, "Kaunter Stok");

    // Track Milo on the till's product form, with a count and a low level.
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("settings").click();
    await page.getByText("Menu", { exact: true }).first().click();
    await page.getByText("Milo 1kg").first().click();
    await page.getByTestId("product-track-stock").click();
    await page.getByTestId("product-count-now").fill("2");
    await page.getByTestId("product-low-stock").fill("3");
    await shot("01-track");
    await page.getByTestId("product-save").click();
    await page.getByText("2 on hand").first().waitFor({ timeout: 10_000 });
    await toRegister(page);

    // Receive 10 Milo (found by its SKU and Enter) and 5 red T-shirts.
    await openStock(page);
    await shot("02-stock-list");
    await visible(page, "stock-receive").click();
    await visible(page, "stock-find").fill("MILO");
    await visible(page, "stock-find").press("Enter");
    await visible(page, "stock-quantity-Milo 1kg").fill("10");
    await visible(page, "stock-find").fill("TEE-R");
    await visible(page, "stock-find").press("Enter");
    await visible(page, "stock-quantity-T-shirt Red / M").fill("5");
    await visible(page, "stock-supplier").fill("Nestlé Sdn Bhd");
    await visible(page, "stock-reference").fill("DO-4471");
    await shot("03-receive");
    await visible(page, "stock-receive-save").click();
    await visible(page, "stock-message").getByText("Received 2 items.").waitFor();
    await visible(page, "stock-row-Milo 1kg").getByText("12").waitFor();
    await toRegister(page);

    // Sell 2 Milo and a red T-shirt chosen from the T-shirt's tile.
    await scan(page, "MILO");
    await scan(page, "MILO");
    await visible(page, "product-T-shirt").click();
    await page.getByTestId("variant-Red / M").waitFor();
    await page.getByText("5 on hand").waitFor();
    await shot("04-variants");
    await page.getByTestId("variant-Red / M").click();
    await page.getByText("T-shirt Red / M").last().waitFor();
    await payCash(page, { openShift: true });
    await page.getByTestId("new-order").click();
    await visible(page, "register-search").waitFor();

    // The price check: Milo's level.
    await visible(page, "price-check").click();
    await scan(page, "MILO");
    await visible(page, "price-check-stock").getByText("In stock: 10").waitFor({ timeout: 10_000 });
    await shot("05-price-check");
    await visible(page, "price-check-done").click();

    // Refund everything: the Milo back on the shelf, the T-shirt written off.
    await visible(page, "open-orders").click();
    await page.getByTestId("orders-tab-paid").click();
    await page
      .getByText(/K1-T1-0001/)
      .first()
      .click();
    await page.getByTestId("refund").click();
    await page.getByTestId("refund-reason").fill("Customer changed mind");
    await page.getByText("Everything", { exact: true }).click();
    await page.getByTestId("refund-restock-T-shirt Red / M-off").click();
    await shot("06-refund-restock");
    await page.getByTestId("refund-confirm").click();
    await page.getByTestId("receipt").waitFor();
    await page.getByTestId("new-order").click();
    await visible(page, "register-search").waitFor();

    // A stock take: three scans of Milo, a sale of one before saving.
    await openStock(page);
    await visible(page, "stock-row-Milo 1kg").getByText("12").waitFor({ timeout: 10_000 });
    await visible(page, "stock-take").click();
    await visible(page, "stock-take-search").waitFor();
    for (let i = 0; i < 3; i++) await scan(page, "MILO");
    await visible(page, "stock-take-diff-Milo 1kg").getByText("−9").waitFor();
    await shot("07-stock-take");
    await back(page).click();
    await visible(page, "stock-receive").waitFor();
    await toRegister(page);
    await scan(page, "MILO");
    await payCash(page);
    await page.getByTestId("new-order").click();
    await openStock(page);
    await page
      .getByTestId("stock-take")
      .getByText(/1 counted/)
      .waitFor();
    await visible(page, "stock-take").click();
    await visible(page, "stock-take-note").fill("Shelf count");
    await shot("08-stock-take-review");
    await visible(page, "stock-take-finish").click();
    await visible(page, "stock-message").waitFor();
    // 3 counted, 1 sold since: 2 left.
    await visible(page, "stock-row-Milo 1kg").getByText("2", { exact: true }).waitFor();
    await visible(page, "stock-row-Milo 1kg").click();
    await visible(page, "stock-history-counted").waitFor();
    await shot("09-history");
    await toRegister(page);

    // Sugar has nothing on hand: the notice, and the sale goes on.
    await scan(page, "GULA");
    await visible(page, "stock-notice").waitFor();
    await page.getByText("Gula 1kg").last().waitFor();
    await shot("10-out-of-stock");
    await payCash(page);
    await page.getByTestId("new-order").click();

    // The back office's stock page agrees with the till, through the hub.
    await openStock(page);
    const till = {};
    for (const name of ["Milo 1kg", "Gula 1kg", "T-shirt Red / M"]) {
      till[name] = (await visible(page, `stock-row-${name}`).textContent()) ?? "";
    }
    let agreed = false;
    for (let tries = 0; tries < 40 && !agreed; tries++) {
      const { rows } = await office("GET", "/api/admin/stock?filter=all");
      const at = (name) => rows.find((row) => row.name === name)?.onHand;
      agreed =
        at("Milo 1kg") === 2000 && at("Gula 1kg") === -1000 && at("T-shirt Red / M") === 4000;
      if (!agreed) await page.waitForTimeout(500);
    }
    if (!agreed) problems.push("the back office's stock page doesn't agree with the till");
    if (!till["Milo 1kg"].includes("2") || !till["Gula 1kg"].includes("−1"))
      problems.push(`the till's levels read ${JSON.stringify(till)}`);
    if (!till["T-shirt Red / M"].includes("4"))
      problems.push(`the T-shirt written off went back: ${till["T-shirt Red / M"]}`);

    // Phone size, in Malay and Chinese.
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [language, prompt, title, suffix] of [
      ["Bahasa Melayu", "Masukkan PIN anda", "Stok", "ms"],
      ["简体中文", "输入 PIN", "库存", "zh"],
    ]) {
      await page.goto(url);
      await page.getByText(language, { exact: true }).click();
      await page.getByText(prompt).waitFor({ timeout: 30_000 });
      for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
      await visible(page, "register-search").waitFor();
      await visible(page, "product-T-shirt").click();
      await page.getByTestId("variant-Red / M").waitFor();
      await page.waitForTimeout(400);
      await shot(`11-variants-phone-${suffix}`);
      await visible(page, "variant-close").click();
      await visible(page, "staff-menu").click();
      await visible(page, "stock").click();
      await page.getByText(title, { exact: true }).first().waitFor();
      await visible(page, "stock-row-Milo 1kg").waitFor();
      await shot(`12-stock-phone-${suffix}`);
      await visible(page, "stock-row-Milo 1kg").click();
      await page.getByTestId("product-stock").waitFor();
      await page.waitForTimeout(400);
      await shot(`13-history-phone-${suffix}`);
      await visible(page, "product-stock-close").click();
      await visible(page, "stock-take").click();
      await visible(page, "stock-take-search").waitFor();
      await scan(page, "TEE-B");
      await visible(page, "stock-take-line-T-shirt Blue / M").waitFor();
      await shot(`14-stock-take-phone-${suffix}`);
      await visible(page, "stock-take-discard").click();
      await visible(page, "stock-take-discard-confirm").click();
      await visible(page, "stock-receive").waitFor();
    }
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await shot("failed").catch(() => {});
  }
  await context.close();
  return problems.length > 0 ? `stock: ${problems.join("; ")}` : null;
}

/** Runs the stock smoke with a hub of its own; returns failure messages. */
export async function stockSmoke({ browser, dist, shots, port, hubPort }) {
  const app = new URL("..", import.meta.url).pathname;
  const failures = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const hubData = mkdtempSync(join(tmpdir(), "openkedai-smoke-stock-hub-"));
    const hub = spawn("node", [join(app, "..", "server", "dist", "main.js")], {
      env: {
        ...process.env,
        PORT: String(hubPort),
        OPENKEDAI_HOST: "127.0.0.1",
        OPENKEDAI_DATA_DIR: hubData,
        OPENKEDAI_SETUP_CODE: SETUP_CODE,
        OPENKEDAI_MDNS: "off",
        OPENKEDAI_HUB_NAME: "Stock hub",
        OPENKEDAI_LOG_LEVEL: "warn",
      },
      stdio: "inherit",
    });
    const server = serve(dist, port, hubPort);
    let failure = null;
    try {
      for (let tries = 0; tries < 100; tries++) {
        const up = await fetch(`http://127.0.0.1:${hubPort}/health`).then(
          (response) => response.ok,
          () => false,
        );
        if (up) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      failure = await flow(browser, {
        url: `http://localhost:${port}/`,
        hubUrl: `http://127.0.0.1:${hubPort}`,
        shots,
      }).catch((error) => `stock: ${error.message.split("\n")[0]}`);
    } finally {
      server.close();
      hub.kill();
      await new Promise((resolve) => hub.once("exit", resolve));
      rmSync(hubData, { recursive: true, force: true });
    }
    if (!failure) break;
    // expo-sqlite's web build can time out a synchronous call on a busy machine: retry once.
    if (attempt === 1) console.log(`stock: retrying after "${failure}"`);
    else failures.push(failure);
  }
  if (failures.length === 0) console.log("stock: done");
  return failures;
}

// Alone: reuse the web build and the server build from the last full run.
if (import.meta.url === `file://${process.argv[1]}`) {
  const dist = join(new URL("..", import.meta.url).pathname, ".smoke", "web");
  const shots = join(new URL("..", import.meta.url).pathname, ".smoke", "screens");
  if (!existsSync(dist))
    throw new Error("No .smoke/web: run pnpm --filter @openkedai/pos smoke:web first");
  mkdirSync(shots, { recursive: true });
  const base = Number(process.env.SMOKE_PORT_BASE ?? 8090);
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch();
  const failures = await stockSmoke({ browser, dist, shots, port: base + 10, hubPort: base + 11 });
  await browser.close();
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
}

/**
 * The customer display from the till's side in the POS web smoke (ADR 0041, the till plan's Part
 * B), against a real hub of its own: a shop's till joins, Settings → Customer display pairs a
 * display, and a second browser page opens the hub's `/display` page with the code. Ringing up an
 * item shows it there (the time from the tap to the text is logged, and fails above 1 s), an item
 * sold by weight reads `0.346 kg`, cash typed at checkout shows the change, paying shows the
 * thank-you, a new order then locking the till shows idle; the settings list the display and Remove
 * sends it back to pairing. Screenshots: `.smoke/screens/display-*` (the till and the display, at
 * 1280×800 and 800×1280 for the display).
 *
 * Run by `web-smoke.mjs` after the server build; alone, reusing `.smoke/web` and the server build
 * from the last full run, with `node scripts/web-smoke-display.mjs` (ports SMOKE_PORT_BASE + 8, + 9).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backOffice, joinHub, SETUP_CODE, serve } from "./web-smoke-retail.mjs";

const visible = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();

/** Items for the shop: one by the piece, one sold by the kilogram (ADR 0039). */
const ITEMS = [
  "name,category,price,tax_code,sku,barcodes,unit",
  "Teh Botol,Minuman,2.50,NT,TB-1,,",
  "Udang,Segar,12.90,NT,UD-1,,kg",
].join("\r\n");

async function flow(browser, { url, hubUrl, shots }) {
  const problems = [];
  const office = await backOffice(hubUrl);
  await office("PATCH", "/api/admin/outlet", { registerMode: "retail" });
  const preview = await office("POST", "/api/admin/products/import/preview", { csv: ITEMS });
  await office("POST", "/api/admin/products/import", {
    csv: ITEMS,
    fingerprint: preview.fingerprint,
  });

  const tillContext = await browser.newContext({ viewport: { width: 1194, height: 834 } });
  const till = await tillContext.newPage();
  till.on("pageerror", (error) => problems.push(`till: ${error.message}`));
  const tillShot = (step) => till.screenshot({ path: join(shots, `display-till-${step}.png`) });
  const displayContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const display = await displayContext.newPage();
  display.on("pageerror", (error) => problems.push(`display: ${error.message}`));
  const displayShot = (step) =>
    display.screenshot({ path: join(shots, `display-${step}.png`), animations: "disabled" });
  const screen = (kind) => display.locator(`[data-testid=display-screen][data-screen=${kind}]`);
  try {
    await joinHub(till, url, (await office("POST", "/api/admin/pairing")).code, "Kaunter 1");

    // Settings → Customer display → Pair a display.
    await till.getByTestId("staff-menu").click();
    await till.getByTestId("settings").click();
    await till.getByText("Customer display", { exact: true }).first().click();
    await till.getByTestId("display-pair").click();
    const code = (await till.getByTestId("display-pairing-code").textContent()).trim();
    await till.getByTestId("display-pairing-qr").waitFor();
    await tillShot("1-pairing");

    // The display: the hub's page, the code typed, paired.
    await display.goto(`${hubUrl}/display`);
    await display.getByTestId("display-code").fill(code);
    await display.getByRole("button", { name: "Pair" }).click();
    await screen("idle").and(display.locator("[data-status=live]")).waitFor({ timeout: 15_000 });
    await displayShot("1-idle");

    await till.getByTestId("display-pairing-done").click();
    await till.getByTestId("display-D1").waitFor();
    await tillShot("2-listed");
    await till.getByText("Back", { exact: true }).click();
    await visible(till, "register-search").waitFor();

    // Ring up: the line shows on the display within a second.
    const tapped = Date.now();
    await visible(till, "product-Teh Botol").click();
    await display.getByTestId("display-line").getByText("Teh Botol").waitFor({ timeout: 5000 });
    const delay = Date.now() - tapped;
    console.log(`display: tap to text ${delay} ms`);
    if (delay > 1000) problems.push(`the display showed the item ${delay} ms after the tap`);

    // An item sold by weight: its weight with the unit.
    await visible(till, "product-Udang").click();
    await till.getByTestId("weight-amount").fill("0.346");
    await till.getByTestId("weight-add").click();
    await display.getByTestId("display-line").getByText("0.346 kg").waitFor({ timeout: 5000 });
    await display.getByTestId("display-total").getByText("RM6.96").waitFor();
    await displayShot("2-order-1280x800");
    await display.setViewportSize({ width: 800, height: 1280 });
    await display.waitForTimeout(400);
    await displayShot("2-order-800x1280");
    await display.setViewportSize({ width: 1280, height: 800 });
    await tillShot("3-order");

    // Checkout in cash: RM50 typed shows the change; paying shows the thank-you.
    await till.getByTestId("charge").last().click();
    await till.getByTestId("checkout-open-shift").click();
    await till.getByTestId("opening-float").fill("100");
    await till.getByTestId("open-shift").click();
    await till.getByTestId("close-shift").waitFor();
    await till.getByTestId("shift-done").click();
    await till.getByTestId("cash-tendered").fill("50");
    await screen("payment").waitFor({ timeout: 5000 });
    await display.getByTestId("display-change").getByText("RM43.05").waitFor({ timeout: 5000 });
    await displayShot("3-payment");
    await till.getByTestId("pay-cash").click();
    await till.getByTestId("receipt").waitFor();
    await screen("thanks").waitFor({ timeout: 5000 });
    await displayShot("4-thanks");

    // A new order replaces the thank-you; locking the till shows idle.
    await till.getByTestId("new-order").click();
    await visible(till, "product-Teh Botol").click();
    await display.getByTestId("display-line").getByText("Teh Botol").waitFor({ timeout: 5000 });
    await till.getByTestId("staff-menu").click();
    await till.getByTestId("lock").click();
    await screen("idle").waitFor({ timeout: 5000 });

    // Remove from the till's settings: the display goes back to pairing.
    for (const digit of "1234") await till.getByTestId(`pin-${digit}`).click();
    await till.getByTestId("staff-menu").click();
    await till.getByTestId("settings").click();
    await till.getByText("Customer display", { exact: true }).first().click();
    await till.getByTestId("display-remove-D1").click();
    await till.getByText("No display follows this till.").waitFor();
    await display.getByTestId("display-removed").waitFor({ timeout: 15_000 });
    await displayShot("5-removed");
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await tillShot("failed").catch(() => {});
    await displayShot("failed").catch(() => {});
  }
  await tillContext.close();
  await displayContext.close();
  return problems.length > 0 ? `display: ${problems.join("; ")}` : null;
}

/** Runs the display smoke with a hub of its own; returns failure messages. */
export async function displaySmoke({ browser, dist, shots, port, hubPort }) {
  const app = new URL("..", import.meta.url).pathname;
  const failures = [];
  // A fresh hub each attempt: the shop's first-run setup happens once per hub.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const hubData = mkdtempSync(join(tmpdir(), "openkedai-smoke-display-hub-"));
    const hub = spawn("node", [join(app, "..", "server", "dist", "main.js")], {
      env: {
        ...process.env,
        PORT: String(hubPort),
        OPENKEDAI_HOST: "127.0.0.1",
        OPENKEDAI_DATA_DIR: hubData,
        OPENKEDAI_SETUP_CODE: SETUP_CODE,
        OPENKEDAI_MDNS: "off",
        OPENKEDAI_HUB_NAME: "Display hub",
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
      }).catch((error) => `display: ${error.message.split("\n")[0]}`);
    } finally {
      server.close();
      hub.kill();
      await new Promise((resolve) => hub.once("exit", resolve));
      rmSync(hubData, { recursive: true, force: true });
    }
    if (!failure) break;
    // expo-sqlite's web build can time out a synchronous call on a busy machine: retry once.
    if (attempt === 1) console.log(`display: retrying after "${failure}"`);
    else failures.push(failure);
  }
  if (failures.length === 0) console.log("display: done");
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
  const failures = await displaySmoke({
    browser,
    dist,
    shots,
    port: base + 8,
    hubPort: base + 9,
  });
  await browser.close();
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
}

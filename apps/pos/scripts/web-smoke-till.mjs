/**
 * The till's screens in the POS web smoke (ADR 0042, the till plan's Part B), at tablet and phone
 * sizes, on one device each (no hub). A shop with a receipt printer that is the virtual printer
 * (`scripts/virtual-printer.ts`, reached through the web build's `openkedaiPrint` seam): `3*` typed
 * slowly then a fast keyboard scan adds 3; the Qty pad then a tap adds 2; a typed quantity for an
 * item sold by weight is refused; the price check shows a card and adds nothing; a cash sale's
 * receipt prints with its code; the receipt's code typed into the register's search opens it, with
 * Refund for the owner; the Orders screen's search by number finds it; a code of a sale that isn't
 * here says so; labels for the items changed since the last print reach the printer (an item sold
 * by weight per kg); Generate gives an item a shop-made code; the register with a quantity and the
 * price check in Malay and Chinese. Screenshots go to `.smoke/screens/till-*`.
 *
 * Run by `web-smoke.mjs` against its web build; alone, reusing `.smoke/web` from the last full
 * run, with `node scripts/web-smoke-till.mjs` (ports SMOKE_PORT_BASE + 6 and + 7).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { extname, join } from "node:path";

const SIZES = [
  ["till-tablet", 1194, 834],
  ["till-phone", 390, 844],
];
/** The retail sample goods' codes (`seedSampleMenu(…, "retail")`). */
const WATER = "0400000000015";
const BISCUITS = "0400000000022";

/** GS1's check digit over `digits`. */
function check(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    sum += Number(digits[digits.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}
const ean = (twelve) => `${twelve}${check(twelve)}`;
/** ADR 0042's receipt code: R, format 1, the till's number, the local date, the count, the part. */
function receiptCode(device, date, count, part = 0) {
  const pad = (value, width) => String(value).padStart(width, "0");
  const body = `1${pad(device, 3)}${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}${pad(count, 5)}${pad(part, 2)}`;
  return `R${body}${check(body)}`;
}

const visible = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();
const blur = (page) => page.evaluate(() => document.activeElement?.blur?.());

async function pin(page) {
  for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
}

/** Keys typed with nothing focused: fast (a scanner, then Enter) or slow (a person). */
async function keys(page, text, { delay = 5, enter = true } = {}) {
  await blur(page);
  await page.keyboard.type(text, { delay });
  if (enter) await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
}

/** The cart's text: the panel on a tablet, the cart sheet on a phone (opened and closed again). */
async function cartText(page, narrow) {
  if (!narrow) return page.locator("body").textContent();
  await page.getByTestId("view-cart").click();
  await page.getByTestId("charge").last().waitFor();
  await page.waitForTimeout(300);
  const text = await page.locator("body").textContent();
  await page.getByText("Done", { exact: true }).last().click();
  await page.waitForTimeout(300);
  return text;
}

/** The virtual printer on `port`: every job it printed, as its readable text. */
function virtualPrinter(port) {
  const root = new URL("../../..", import.meta.url).pathname;
  const child = spawn("node", [join(root, "scripts", "virtual-printer.ts"), String(port)], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  return {
    text: () => output,
    /** Waits until the printed text since `from` holds `expected`. */
    async printed(expected, from = 0) {
      for (let waited = 0; waited < 15_000; waited += 200) {
        if (output.slice(from).includes(expected)) return output.slice(from);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      throw new Error(`the virtual printer never printed "${expected}"`);
    },
    ready: async () => {
      for (let waited = 0; waited < 15_000; waited += 100) {
        if (output.includes("listening")) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error("the virtual printer didn't start");
    },
    stop: () => child.kill(),
  };
}

async function shop(browser, { url, shots, name, width, height, printer, printerPort }) {
  const problems = [];
  const narrow = width < 768;
  const context = await browser.newContext({ viewport: { width, height } });
  // The web build can't open a socket: jobs go to the virtual printer from here.
  await context.exposeFunction("openkedaiPrint", async (host, port, base64) => {
    await new Promise((resolve, reject) => {
      const socket = connect(port, host, () => socket.end(Buffer.from(base64, "base64")));
      socket.on("close", resolve);
      socket.on("error", reject);
    });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  const shot = (step) => page.screenshot({ path: join(shots, `${name}-${step}.png`) });
  const cart = () => cartText(page, narrow);
  try {
    await page.goto(url);
    await page.getByText("Set up your shop").waitFor({ timeout: 30_000 });
    await page.getByTestId("setup-outlet-name").fill("Kedai Runcit Ah Seng");
    await page.getByTestId("setup-owner-name").fill("Ah Seng");
    await page.getByTestId("setup-pin").fill("1234");
    await page.getByTestId("setup-sst").fill("W10-1808-32000123");
    await page.getByTestId("setup-kind-retail").click();
    await page.getByTestId("setup-start").click();
    await page.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
    await pin(page);
    await visible(page, "register-search").waitFor({ timeout: 30_000 });

    // A receipt printer: the virtual printer, 58 mm.
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("settings").click();
    await page.getByText("Printers", { exact: true }).click();
    await page.getByText("Add printer").click();
    await page.getByTestId("printer-name").fill("Kaunter");
    await page.getByTestId("printer-host").fill("127.0.0.1");
    await page.getByTestId("printer-port").fill(String(printerPort));
    await page.getByText("58 mm", { exact: true }).click();
    await page.getByTestId("printer-barcode-image").waitFor();
    await page.getByTestId("printer-save").click();
    await page.getByText(`127.0.0.1:${printerPort}`).waitFor();
    await page.getByTestId("printer-receipt-barcode").waitFor();
    await shot("1-printers");
    await page.getByText("Back", { exact: true }).click();
    await visible(page, "register-search").waitFor();

    // "3*" typed by a person, then a keyboard scanner's burst: three waters.
    await keys(page, "3*", { delay: 150, enter: false });
    await visible(page, "qty-chip").waitFor();
    await shot("2-qty-typed");
    await keys(page, WATER);
    if (!(await cart()).includes("3 × Air Mineral 500ml"))
      problems.push("3* then a scan didn't add 3 waters");
    if ((await visible(page, "register-search").inputValue()) !== "")
      problems.push("the search kept the 3* after the scan");

    // The Qty pad, then a tap on a tile: two biscuits.
    await visible(page, "register-qty").click();
    await page.getByTestId("qty-key-2").click();
    await page.getByTestId("qty-value").getByText("× 2").waitFor();
    await shot("3-qty-pad");
    await page.getByTestId("qty-set").click();
    await visible(page, "qty-chip").waitFor();
    await visible(page, "product-Biskut Kelapa").click();
    await page.waitForTimeout(500);
    if (!(await cart()).includes("2 × Biskut Kelapa"))
      problems.push("Qty 2 then a tap didn't add 2");
    if ((await page.locator('[data-testid="qty-chip"]:visible').count()) > 0)
      problems.push("the quantity stayed after it was used");

    // A typed quantity for an item sold by weight: refused, said, cleared.
    await keys(page, "2*banan", { delay: 100, enter: false });
    await visible(page, "result-Bananas").click();
    await visible(page, "scan-notice").waitFor();
    const refused = await visible(page, "scan-notice").textContent();
    if (!refused.includes("Bananas is sold by weight"))
      problems.push(`a quantity for Bananas said "${refused}"`);
    if ((await page.locator('[data-testid="weight-amount"]').count()) > 0)
      problems.push("a refused quantity still opened the weight sheet");
    await shot("4-qty-refused");
    await visible(page, "scan-notice-close").click();
    await visible(page, "register-search").fill("");

    // The price check: a scan shows the card and adds nothing; the next scan replaces it.
    const before = await cart();
    await visible(page, "price-check").click();
    await visible(page, "price-check-strip").waitFor();
    await keys(page, BISCUITS);
    await visible(page, "price-check-card").getByText("Biskut Kelapa").waitFor();
    await keys(page, WATER);
    await visible(page, "price-check-card").getByText("Air Mineral 500ml").waitFor();
    await page.waitForTimeout(300);
    await shot("5-price-check");
    await visible(page, "register-search").fill("banan");
    await visible(page, "result-Bananas").click();
    await visible(page, "price-check-price").getByText("RM5.90/kg").waitFor();
    await page.waitForTimeout(300);
    await shot("5-price-check-weighed");
    await visible(page, "register-search").fill("");
    const counted = (text) => (text.match(/\d+ × /g) ?? []).join("");
    if (counted(await cart()) !== counted(before)) problems.push("the price check added an item");
    await visible(page, "price-check-done").click();

    // Pay in cash; the receipt prints with its code under the totals.
    const from = printer.text().length;
    if (narrow) await page.getByTestId("view-cart").click();
    await page.getByTestId("charge").last().click();
    await page.getByTestId("checkout-open-shift").click();
    await page.getByTestId("opening-float").fill("100");
    await page.getByTestId("open-shift").click();
    await page.getByTestId("close-shift").waitFor();
    await page.getByTestId("shift-done").click();
    await page.getByText(/^Exact /).click();
    await page.getByTestId("receipt").waitFor();
    const receiptText = await page.getByTestId("receipt").textContent();
    await page.getByTestId("print-receipt").click();
    const receipt = await printer.printed("K1-T1-0001", from).catch((error) => {
      problems.push(error.message);
      return "";
    });
    if (receipt && !/\[IMAGE 384x\d+\]\s*K1-T1-0001/.test(receipt))
      problems.push("the printed receipt has no code above its number");
    await page.getByTestId("new-order").click();
    await visible(page, "register-search").waitFor();

    // The receipt's code typed into the search (or sent by a scanner): the receipt, with Refund.
    // The receipt's own date (dd/mm/yyyy on screen): a run across midnight keeps the sale's day.
    const [, dd, mm, yyyy] = /(\d{2})\/(\d{2})\/(\d{4})/.exec(receiptText) ?? [];
    const today = `${yyyy}-${mm}-${dd}`;
    const code = receiptCode(1, today, 1);
    await visible(page, "register-search").fill(code.toLowerCase());
    await visible(page, "register-search").press("Enter");
    await page.getByTestId("receipt").waitFor();
    await page.getByTestId("refund").waitFor();
    await shot("6-receipt-from-scan");
    await page.getByTestId("refund").click();
    await page.getByTestId("refund-reason").waitFor();
    await shot("7-refund");
    await page.goBack();
    await page.getByTestId("receipt").waitFor();
    await page.getByTestId("new-order").click();
    await visible(page, "register-search").waitFor();

    // A code of a sale that isn't on this till says so.
    await keys(page, receiptCode(3, today, 42));
    // No hub: another till's sale can't be here, so it isn't this shop's (ADR 0042).
    await visible(page, "scan-notice")
      .getByText(/isn't a sale of this shop/)
      .waitFor();
    await shot("8-receipt-missing");
    await visible(page, "scan-notice-close").click();

    // Orders → Paid: the search by number.
    await visible(page, "open-orders").click();
    await page.getByTestId("orders-tab-paid").click();
    await page.getByTestId("receipt-search").fill("0001");
    await page.getByTestId("receipt-result").first().waitFor();
    await shot("9-orders-search");
    await page.getByTestId("receipt-result").first().click();
    await page.getByTestId("receipt").waitFor();
    await page.getByTestId("new-order").click();
    await visible(page, "register-search").waitFor();

    // Labels: everything changed since the last print (none yet), to the virtual printer.
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("labels").click();
    await page.getByTestId("labels-mode-changed").click();
    await page.getByTestId("labels-changed").waitFor();
    await page.waitForTimeout(400);
    await shot("10-labels");
    const labelsFrom = printer.text().length;
    await page.getByTestId("labels-print").click();
    await page.getByTestId("labels-message").waitFor();
    const labels = await printer.printed("RM5.90 / kg", labelsFrom).catch((error) => {
      problems.push(error.message);
      return "";
    });
    if (labels && !labels.includes(WATER)) problems.push("the labels have no water's code");
    await page.getByTestId("labels-done").click();
    await visible(page, "register-search").waitFor();

    // Generate: a shop-made code from this device's segment (T1: 04 001 …).
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("settings").click();
    await page.getByText("Menu", { exact: true }).click();
    await page.getByText("Sayur-sayuran").first().click();
    await page.getByTestId("barcode-generate").click();
    await page.getByTestId(`barcode-${ean("040010000001")}`).waitFor();
    await shot("11-generated");
    await page.getByText("Cancel", { exact: true }).last().click();
    await page.getByText("Back", { exact: true }).click();
    await visible(page, "register-search").waitFor();

    // The register with a quantity and the price check's card, in Malay and Chinese.
    for (const [language, prompt, chip, suffix] of [
      ["Bahasa Melayu", "Masukkan PIN anda", "Item seterusnya × 4", "ms"],
      ["简体中文", "输入 PIN", "下一件 × 4", "zh"],
    ]) {
      await page.reload();
      await page.getByText(language, { exact: true }).click();
      await page.getByText(prompt).waitFor({ timeout: 30_000 });
      await pin(page);
      await visible(page, "register-search").waitFor();
      await keys(page, "4*", { delay: 150, enter: false });
      await page.getByText(chip).waitFor();
      await visible(page, "price-check").click();
      await keys(page, BISCUITS);
      await visible(page, "price-check-card").waitFor();
      await page.waitForTimeout(400);
      await shot(`12-price-check-${suffix}`);
    }
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await shot("failed").catch(() => {});
  }
  await context.close();
  return problems.length > 0 ? `${name}: ${problems.join("; ")}` : null;
}

/** Runs the till smoke against a web build at `url`; returns failure messages. */
export async function tillSmoke({ browser, url, shots, printerPort }) {
  const printer = virtualPrinter(printerPort);
  const failures = [];
  try {
    await printer.ready();
    for (const [name, width, height] of SIZES) {
      // expo-sqlite's web build can time out a synchronous call on a busy machine: retry once.
      const run = () => shop(browser, { url, shots, name, width, height, printer, printerPort });
      const first = await run();
      if (!first) continue;
      console.log(`${name}: retrying after "${first}"`);
      const second = await run();
      if (second) failures.push(second);
    }
  } finally {
    printer.stop();
  }
  if (failures.length === 0) console.log("till: done");
  return failures;
}

// Alone: serve `.smoke/web` from the last full run.
if (import.meta.url === `file://${process.argv[1]}`) {
  const app = new URL("..", import.meta.url).pathname;
  const dist = join(app, ".smoke", "web");
  const shots = join(app, ".smoke", "screens");
  if (!existsSync(dist))
    throw new Error("No .smoke/web: run pnpm --filter @openkedai/pos smoke:web first");
  mkdirSync(shots, { recursive: true });
  const base = Number(process.env.SMOKE_PORT_BASE ?? 8090);
  const port = base + 6;
  const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" };
  const server = createServer(async (request, response) => {
    response.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    const path = join(dist, decodeURIComponent(new URL(request.url, "http://x").pathname));
    try {
      const body = await readFile(path);
      response.setHeader("Content-Type", types[extname(path)] ?? "application/octet-stream");
      response.end(body);
    } catch {
      response.setHeader("Content-Type", "text/html");
      response.end(await readFile(join(dist, "index.html")));
    }
  }).listen(port);
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch();
  const failures = await tillSmoke({
    browser,
    url: `http://localhost:${port}/`,
    shots,
    printerPort: base + 7,
  });
  await browser.close();
  server.close();
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
}

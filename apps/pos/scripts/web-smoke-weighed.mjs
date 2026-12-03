/**
 * The M15b part of the POS web smoke test (ADR 0039): items sold by weight, at tablet and phone
 * sizes, on one device each (no hub). A shop: an item sold by the kilogram with a tare and a scale
 * code (the product form's "Sold by"), scale label rules 22 weight and 21 price (Settings →
 * Scanner, with Try a code), Udang weighed in its container on the weight sheet, Bananas typed with
 * a comma, a weight label and a price label through the keyboard scanner, an unknown scale code's
 * notice, a weight changed on the line sheet, cash checkout and the receipt's measure lines, part
 * of a weight refunded, and the weight sheet and cart in Malay and Chinese. A café: a fish weighed
 * then given an option on the item sheet, and an items split with the fish shared.
 * Screenshots go to `.smoke/screens/weighed-*`.
 *
 * Run by `web-smoke.mjs` against its web build (single-device shops need no hub); alone, reusing
 * `.smoke/web` from the last full run, with `node scripts/web-smoke-weighed.mjs` (port 8496).
 */
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join } from "node:path";

const SIZES = [
  ["weighed-tablet", 1194, 834],
  ["weighed-phone", 390, 844],
];

/** GS1's check digit. */
function ean(twelve) {
  let sum = 0;
  for (let i = 0; i < twelve.length; i++) {
    sum += Number(twelve[twelve.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return `${twelve}${(10 - (sum % 10)) % 10}`;
}
/** Bananas (scale code 101, RM5.90/kg in the retail sample goods): 0.346 kg, and RM2.05. */
const WEIGHT_LABEL = ean("220010100346");
const PRICE_LABEL = ean("210010100205");
const UNKNOWN_LABEL = ean("220999900346");

const visible = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();
const blur = (page) => page.evaluate(() => document.activeElement?.blur?.());

async function pin(page) {
  for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
}

/** A keyboard scanner: every key a few milliseconds apart, then Enter. */
async function scan(page, code) {
  await blur(page);
  await page.keyboard.type(code, { delay: 5 });
  await page.keyboard.press("Enter");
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

async function setUp(page, url, kind) {
  await page.goto(url);
  await page.getByText("Set up your shop").waitFor({ timeout: 30_000 });
  await page.getByTestId("setup-outlet-name").fill(kind === "retail" ? "Pasar Mini" : "Ikan Bakar");
  await page.getByTestId("setup-owner-name").fill("Mei Ling");
  await page.getByTestId("setup-pin").fill("1234");
  await page.getByTestId("setup-sst").fill("W10-1808-32000123");
  if (kind === "retail") await page.getByTestId("setup-kind-retail").click();
  await page.getByTestId("setup-start").click();
  await page.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
  await pin(page);
}

/** Settings → Menu → Add item, sold by the kilogram. */
async function addWeighedItem(page, { name, price, tare, scaleCode, group, shot }) {
  await page.getByTestId("staff-menu").click();
  await page.getByTestId("settings").click();
  await page.getByText("Menu", { exact: true }).click();
  await page.getByText("Add item").first().click();
  await page.getByTestId("product-name").fill(name);
  await page.getByTestId("product-sold-by-kg").click();
  await page.getByText("Price per kg (RM)").waitFor();
  if (await page.getByTestId("product-open-price").count())
    throw new Error("an item sold by weight offers Price at sale");
  await page.getByTestId("product-price").fill(price);
  if (tare) await page.getByTestId("product-tare").fill(tare);
  if (scaleCode) await page.getByTestId("product-scale-code").fill(scaleCode);
  // The menu behind the sheet lists option groups too: the form's chip is the last.
  if (group) await page.getByText(group, { exact: true }).last().click();
  await page.waitForTimeout(300);
  if (shot) await shot();
  await page.getByTestId("product-save").click();
  await page.getByTestId("product-save").waitFor({ state: "detached" });
}

/** Opens the weight sheet for `product`, types `text` and adds it; checks the button's amount. */
async function weigh(page, product, text, amount, shot) {
  await visible(page, `product-${product}`).click();
  await page.getByTestId("weight-amount").fill(text);
  await page.getByText(`Add ${amount}`).waitFor();
  await page.waitForTimeout(500); // the sheet slides up
  if (shot) await shot();
  await page.getByTestId("weight-add").click();
  await page.getByTestId("weight-add").waitFor({ state: "detached" });
}

async function shop(browser, { url, shots, name, width, height }) {
  const problems = [];
  const narrow = width < 768;
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  const shot = (step) => page.screenshot({ path: join(shots, `${name}-${step}.png`) });
  const expect = (text, wanted, where) => {
    for (const piece of wanted) if (!text.includes(piece)) problems.push(`${where}: no ${piece}`);
  };
  try {
    await setUp(page, url, "retail");
    await visible(page, "register-search").waitFor();
    await addWeighedItem(page, {
      name: "Udang",
      price: "12.90",
      tare: "0.015",
      scaleCode: "1234",
      shot: () => shot("1-product-form"),
    });

    // Scale labels: 22 carries a weight, 21 a price.
    await page.getByText("Scanner", { exact: true }).click();
    await page.getByTestId("scale-add").click();
    await page.getByTestId("scale-rule-20").getByText("22", { exact: true }).click();
    await page.getByTestId("scale-rule-22").waitFor();
    await page.getByTestId("scale-add").click();
    await page.getByTestId("scale-rule-20").getByText("21", { exact: true }).click();
    await page.getByTestId("scale-embedded-21-price").click();
    await page.getByTestId("scale-test").fill(WEIGHT_LABEL);
    expect(
      await page.getByTestId("scale-test-result").textContent(),
      ["Scale code 101, 0.346"],
      "try a code",
    );
    await page.getByTestId("scale-test").fill(PRICE_LABEL);
    expect(
      await page.getByTestId("scale-test-result").textContent(),
      ["Scale code 101, RM2.05"],
      "try a price label",
    );
    await page.getByTestId("scale-test").scrollIntoViewIfNeeded();
    await shot("2-scale-labels");
    await page.getByText("Back", { exact: true }).click();
    await visible(page, "product-Udang").waitFor();
    if (!(await page.locator("body").textContent()).includes("RM12.90/kg"))
      problems.push("the register doesn't show Udang's price per kg");
    await shot("3-register");

    // Typed weights: Udang in its container (0.361 − 0.015 = 0.346 kg), Bananas with a comma.
    await weigh(page, "Udang", "0.361", "RM4.46", () => shot("4-weight-sheet"));
    await weigh(page, "Bananas", "0,25", "RM1.48");
    // Scale labels through the keyboard scanner; an unknown scale code says so.
    await scan(page, WEIGHT_LABEL);
    await scan(page, PRICE_LABEL);
    await scan(page, UNKNOWN_LABEL);
    await visible(page, "scan-notice").waitFor();
    expect(
      await visible(page, "scan-notice").textContent(),
      ["No item has scale code 9999."],
      "unknown scale code",
    );
    await shot("5-scale-unknown");
    await visible(page, "scan-notice-close").click();
    expect(
      await cartText(page, narrow),
      [
        "0.346 kg × RM12.90/kg",
        "0.250 kg × RM5.90/kg",
        "0.346 kg × RM5.90/kg",
        "1 × Bananas",
        "RM10.03",
      ],
      "cart",
    );

    // The line sheet changes a weight: 0.300 kg of bananas.
    if (narrow) {
      await page.getByTestId("view-cart").click();
      await page.waitForTimeout(400);
    }
    await page.getByText("0.250 kg × RM5.90/kg").last().click();
    // The sheet fills in the line's weight as it opens: wait for it, or the fill can land first
    // and the weight arrive after it ("0.2500.3"; seen on a busy machine).
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="line-weight"]')?.value.startsWith("0.25"),
    );
    await page.getByTestId("line-weight").fill("0.3");
    await page.waitForTimeout(400);
    await shot("6-line-weight");
    await page.getByText("Update", { exact: true }).last().click();
    await page.getByTestId("line-weight").waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    await shot("7-cart");
    expect(await page.locator("body").textContent(), ["0.300 kg × RM5.90/kg", "RM10.32"], "cart");

    // Checkout in cash; the receipt has the measure lines.
    await page.getByTestId("charge").last().click();
    await page.getByTestId("checkout-open-shift").click();
    await page.getByTestId("opening-float").fill("100");
    await page.getByTestId("open-shift").click();
    await page.getByTestId("close-shift").waitFor();
    await page.getByTestId("shift-done").click();
    await page.getByText(/^Exact /).click();
    await page.getByTestId("receipt").waitFor();
    await shot("8-receipt");
    expect(
      await page.getByTestId("receipt").textContent(),
      ["Udang", "0.346 kg × RM12.90/kg", "0.300 kg × RM5.90/kg", "1 × Bananas", "RM10.32"],
      "receipt",
    );

    // Refund 0.100 kg of the prawns: 100 of 346 g of RM4.46 is RM1.29.
    await page.getByTestId("refund").click();
    await page.getByText("0.346 kg can be refunded").first().waitFor();
    await page.getByTestId("refund-weight").first().fill("0.1");
    await page.getByTestId("refund-reason").fill("Too many");
    await page.getByText("RM1.29").first().waitFor();
    await shot("9-refund");
    await page.getByTestId("refund-confirm").click();
    await page.getByText(/^Refunded RM/).waitFor();

    // The weight sheet and the cart in Malay and Chinese.
    for (const [language, prompt, label, add, suffix] of [
      ["Bahasa Melayu", "Masukkan PIN anda", "Berat (kg)", "Tambah RM4.46", "ms"],
      ["简体中文", "输入 PIN", "重量（kg）", "加入 RM4.46", "zh"],
    ]) {
      await page.reload();
      await page.getByText(language, { exact: true }).click();
      await page.getByText(prompt).waitFor({ timeout: 30_000 });
      await pin(page);
      await visible(page, "product-Udang").click();
      await page.getByText(label).waitFor();
      await page.getByTestId("weight-amount").fill("0.361");
      await page.getByText(add).waitFor();
      await page.waitForTimeout(500);
      await shot(`10-weight-sheet-${suffix}`);
      await page.getByTestId("weight-add").click();
      await page.getByTestId("weight-add").waitFor({ state: "detached" });
      if (narrow) {
        await page.getByTestId("view-cart").click();
        await page.waitForTimeout(400);
      }
      await shot(`11-cart-${suffix}`);
    }
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await shot("failed").catch(() => {});
  }
  await context.close();
  return problems.length > 0 ? `${name}: ${problems.join("; ")}` : null;
}

async function cafe(browser, { url, shots, name, width, height }) {
  const problems = [];
  const narrow = width < 768;
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  const shot = (step) => page.screenshot({ path: join(shots, `${name}-cafe-${step}.png`) });
  try {
    await setUp(page, url, "restaurant");
    await page.getByTestId("product-Nasi Lemak").waitFor();
    await addWeighedItem(page, { name: "Ikan siakap", price: "68.00", group: "Add-ons" });
    await page.getByText("Back", { exact: true }).click();
    await page.getByTestId("table-number").fill("4");
    // Weighed first, then the item sheet for its options, showing the weight.
    await visible(page, "product-Ikan siakap").click();
    await page.getByTestId("weight-amount").fill("0.850");
    await page.getByText("Add RM57.80").waitFor();
    await page.getByTestId("weight-add").click();
    await page.getByText("0.850 kg").first().waitFor();
    await page.getByText("Extra sambal", { exact: false }).click();
    await page.waitForTimeout(400);
    await shot("1-item-sheet");
    await page.getByTestId("item-add").click();
    await page.getByTestId("item-add").waitFor({ state: "detached" });
    await visible(page, "product-Teh Tarik").click();
    await page.getByTestId("item-add").click();
    await page.getByTestId("item-add").waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    const cart = await cartText(page, narrow);
    for (const wanted of ["Ikan siakap", "0.850 kg × RM68.00/kg", "Extra sambal", "RM58.30"]) {
      if (!cart.includes(wanted)) problems.push(`café cart: no ${wanted}`);
    }
    if (narrow) {
      await page.getByTestId("view-cart").click();
      await page.waitForTimeout(400);
    }
    await shot("2-cart");

    // Split by item: the fish shared by two, the teh tarik on part 2.
    await page.getByTestId("charge").last().click();
    await page.getByTestId("checkout-open-shift").click();
    await page.getByTestId("opening-float").fill("100");
    await page.getByTestId("open-shift").click();
    await page.getByTestId("close-shift").waitFor();
    await page.getByTestId("shift-done").click();
    await page.getByTestId("checkout-split").click();
    await page.getByTestId("split-by-items").click();
    await page.getByText("Share", { exact: true }).first().click();
    await page.getByText("P2", { exact: true }).last().click();
    await page.getByTestId("split-preview").waitFor();
    const preview = await page.getByTestId("split-preview").textContent();
    if (!preview.includes("Part 1") || !preview.includes("Part 2"))
      problems.push(`the split preview is ${preview}`);
    await shot("3-split");
    await page.getByTestId("split-save").click();
    await page.getByTestId("parts").waitFor();
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await shot("failed").catch(() => {});
  }
  await context.close();
  return problems.length > 0 ? `${name} café: ${problems.join("; ")}` : null;
}

/** Runs the weighed smoke against a web build at `url`; returns failure messages. */
export async function weighedSmoke({ browser, url, shots }) {
  const failures = [];
  for (const [name, width, height] of SIZES) {
    for (const flow of [shop, cafe]) {
      // expo-sqlite's web build can time out a synchronous call on a busy machine: retry once.
      const first = await flow(browser, { url, shots, name, width, height });
      if (!first) continue;
      console.log(`${name}: retrying after "${first}"`);
      const second = await flow(browser, { url, shots, name, width, height });
      if (second) failures.push(second);
    }
  }
  if (failures.length === 0) console.log("weighed: done");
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
  const port = Number(process.env.SMOKE_PORT_BASE ?? 8490) + 6;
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
  const failures = await weighedSmoke({ browser, url: `http://localhost:${port}/`, shots });
  await browser.close();
  server.close();
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
}

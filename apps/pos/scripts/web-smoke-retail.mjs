/**
 * The M15 part of the POS web smoke test (ADR 0038): the retail register, at tablet and phone
 * sizes. A shop set up on the device: an item with a SKU and barcodes (a UPC-A shown back as 13
 * digits, a taken code refused), search by name and in Chinese, a barcode typed into the search
 * and sent (adds; again: quantity 2), the camera's path through its web hook (held in view adds
 * once), an unknown code's notice, an open-price item, a custom amount at SR8, checkout in cash
 * and a receipt with no table or channel line, nothing sent to a kitchen printer, and the
 * register in Malay and Chinese. Then a shop on a hub of its own with 1,000 imported items: a
 * tablet applies the catalog (Settings → Hub says how long) and search answers in a few
 * milliseconds. Screenshots go to `.smoke/screens/retail-*`.
 *
 * Run by `web-smoke.mjs`, after the web build and the server are built; alone (reusing
 * `.smoke/web` from the last full run) with `node scripts/web-smoke-retail.mjs`, in dark with
 * `SMOKE_SCHEME=dark` (screenshots in `.smoke/screens/dark/`).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { scannerFlow } from "./web-smoke-scanner.mjs";

const SIZES = [
  ["retail-tablet", 1280, 800],
  // A tablet in portrait (an 11-inch iPad's): a wide window with a narrow product column.
  ["retail-tablet-portrait", 820, 1180],
  ["retail-phone", 390, 844],
];
export const SETUP_CODE = "SMKR-2345";
/** The retail sample goods' first two codes (`seedSampleMenu(…, "retail")`). */
const WATER = "0400000000015";
const BISCUITS = "0400000000022";
/**
 * Items on the hub's shop. The web build's expo-sqlite can't apply much more by sync: it spins a
 * fixed count for each synchronous call, and a catalog change of about 1,200 new items ran over
 * it here (1,500 failed, 1,000 passed). Native builds call SQLite directly; the 2,000-item check
 * is done by hand on devices, and `search.test.ts` holds 5,000 to a time budget in Node.
 */
const BIG_CATALOG = Number(process.env.SMOKE_RETAIL_ITEMS ?? 1000);
/** New items per import after the device joined. */
const STEP = 700;

/** GS1's check digit, for the generated items' EAN-13 codes. */
function checkDigit(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    sum += Number(digits[digits.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** Items `from` to `to` (not included) for the import, named in Malay, English and Chinese. */
function productsCsv(from, to) {
  const names = [
    "Biskut kelapa",
    "Milo 1kg",
    "白咖啡 3合1",
    "Kicap manis",
    "Teh uncang",
    "鸡蛋 10粒",
  ];
  const rows = [];
  for (let i = from; i < to; i++) {
    const digits = `0406${String(i).padStart(8, "0")}`;
    const price = `${1 + (i % 50)}.${String((i * 7) % 100).padStart(2, "0")}`;
    rows.push(
      `${names[i % names.length]} ${i + 1},Rak ${1 + (i % 30)},${price},NT,R-${i + 1},${digits}${checkDigit(digits)}`,
    );
  }
  return `name,category,price,tax_code,sku,barcodes\r\n${rows.join("\r\n")}\r\n`;
}

const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" };

/** The web build on `port`, with /api and the live socket passed to the hub on `hubPort`. */
export function serve(dist, port, hubPort) {
  const server = createServer(async (request, response) => {
    if (request.url.startsWith("/api/")) {
      const upstream = httpRequest(
        {
          host: "127.0.0.1",
          port: hubPort,
          path: request.url,
          method: request.method,
          headers: request.headers,
        },
        (answer) => {
          response.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(response);
        },
      );
      upstream.on("error", () => response.writeHead(502).end());
      request.pipe(upstream);
      return;
    }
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
  server.on("upgrade", (request, socket, head) => {
    const upstream = connect(hubPort, "127.0.0.1", () => {
      const headers = Object.entries(request.headers).map(([key, value]) => `${key}: ${value}`);
      upstream.write(
        `${request.method} ${request.url} HTTP/1.1\r\n${headers.join("\r\n")}\r\n\r\n`,
      );
      upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });
  return server;
}

const visible = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();

async function pin(page) {
  for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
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

/** Types into the search, and returns how long the results took to show, in milliseconds. */
async function timedSearch(page, query) {
  return page.evaluate(async (text) => {
    const input = document.querySelector('[data-testid="register-search"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const type = (value) => {
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    type("");
    await new Promise((resolve) => setTimeout(resolve, 150));
    const started = performance.now();
    type(text);
    await new Promise((resolve) => {
      const check = () =>
        document.querySelector('[data-testid^="result-"], [data-testid="search-empty"]')
          ? requestAnimationFrame(() => resolve())
          : requestAnimationFrame(check);
      check();
    });
    return performance.now() - started;
  }, query);
}

async function single(browser, { url, shots, name, width, height }) {
  const problems = [];
  const narrow = width < 768;
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  const shot = (step) => page.screenshot({ path: join(shots, `${name}-${step}.png`) });
  try {
    await page.goto(url);
    await page.getByText("Set up your shop").waitFor({ timeout: 30_000 });
    await page.getByTestId("setup-outlet-name").fill("Kedai Runcit Ah Seng");
    await page.getByTestId("setup-owner-name").fill("Ah Seng");
    await page.getByTestId("setup-pin").fill("1234");
    await page.getByTestId("setup-sst").fill("W10-1808-32000123");
    await page.getByTestId("setup-kind-retail").click();
    await page.getByText("Start with a few sample goods").waitFor();
    await shot("1-setup");
    await page.getByTestId("setup-start").click();
    await page.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
    await pin(page);
    await visible(page, "register-search").waitFor();
    for (const hidden of ["table-number", "tables", "qr-orders-button", "register-search-open"]) {
      if (await page.locator(`[data-testid="${hidden}"]:visible`).count())
        problems.push(`the retail register shows ${hidden}`);
    }
    await shot("2-register");

    // An item with a SKU and two barcodes; a UPC-A comes back as its EAN-13, a taken code is refused.
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("settings").click();
    await page.getByTestId("register-settings").waitFor();
    await shot("3-settings-register");
    await page.getByText("Menu", { exact: true }).click();
    await page.getByText("Add item").first().click();
    await page.getByTestId("product-name").fill("白咖啡 3合1");
    await page.getByTestId("product-price").fill("12.90");
    await page.getByTestId("product-sku").fill("kopi-3in1");
    await page.getByTestId("barcode-input").fill("036000291452");
    await page.getByTestId("barcode-input").press("Enter");
    await page.getByTestId("barcode-0036000291452").waitFor();
    await page.getByTestId("barcode-input").fill("4006381333932");
    await page.getByTestId("barcode-add").click();
    await page
      .getByText("The last digit of 4006381333932 doesn't match. Check the number.")
      .waitFor();
    await page.getByTestId("barcode-input").fill(WATER);
    await page.getByTestId("barcode-add").click();
    await page.getByTestId("product-save").click();
    await page.getByText(`Barcode ${WATER} already belongs to Air Mineral 500ml.`).waitFor();
    await shot("4-product-form");
    await page.getByTestId(`barcode-${WATER}`).click();
    await page.getByTestId("product-save").click();
    await page.getByTestId("product-save").waitFor({ state: "detached" });
    await page.getByText("SKU kopi-3in1", { exact: false }).waitFor();
    await page.getByText("Back", { exact: true }).click();

    // Search by name and in Chinese.
    const search = visible(page, "register-search");
    await search.fill("air");
    await visible(page, "result-Air Mineral 500ml").waitFor();
    await shot("5-search");
    await search.fill("咖啡");
    await visible(page, "result-白咖啡 3合1").waitFor();
    await search.fill("nothing like this");
    await visible(page, "search-empty").waitFor();
    await search.fill("");

    // A barcode typed and sent adds the item; sent again, one more on the same line.
    await search.fill(WATER);
    await search.press("Enter");
    await search.fill(` ${WATER}`);
    await search.press("Enter");
    await page.waitForTimeout(400);
    if (!(await cartText(page, narrow)).includes("2 × Air Mineral 500ml"))
      problems.push("sending the same code twice didn't make 2 × Air Mineral 500ml");
    // The camera's path: a code held in view counts once; seen again after a second, once more.
    for (let frame = 0; frame < 5; frame++) {
      await page.evaluate((code) => globalThis.openkedaiCameraScan?.(code), BISCUITS);
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(1200);
    await page.evaluate((code) => globalThis.openkedaiCameraScan?.(code), BISCUITS);
    await page.waitForTimeout(400);
    if (!(await cartText(page, narrow)).includes("2 × Biskut Kelapa"))
      problems.push("the camera's path didn't make 2 × Biskut Kelapa");
    // A UPC-A finds the EAN-13 stored with a zero.
    await search.fill("036000291452");
    await search.press("Enter");
    // An unknown code says so, and the owner may add an item with it.
    await search.fill("4006381333931");
    await search.press("Enter");
    await visible(page, "scan-notice").waitFor();
    if (
      !(await visible(page, "scan-notice").textContent()).includes(
        "No item has barcode 4006381333931",
      )
    )
      problems.push("the unknown code's notice doesn't name the code");
    await visible(page, "scan-notice-add").waitFor();
    await shot("6-unknown-code");
    await visible(page, "scan-notice-close").click();
    // Keyboard scanners (M15 Part 3).
    await scannerFlow(page, { shot, problems, narrow, cartText });

    // An open-price item asks for its price.
    await visible(page, "product-Sayur-sayuran").click();
    await page.getByTestId("price-amount").fill("3.45");
    await page.getByText("Add RM3.45").waitFor();
    await page.waitForTimeout(500); // the sheet slides up
    await shot("7-open-price");
    await page.getByTestId("price-add").click();
    await page.getByTestId("price-add").waitFor({ state: "detached" });
    // A custom amount at SR8.
    await visible(page, "custom-amount").click();
    await page.getByTestId("price-amount").fill("10");
    await page.getByTestId("custom-name").fill("Sarung");
    await page.getByText("SR8 · ", { exact: false }).click();
    await page.waitForTimeout(300);
    await shot("8-custom-amount");
    await page.getByTestId("price-add").click();
    await page.getByTestId("price-add").waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    if (narrow) {
      await page.getByTestId("view-cart").click();
      await page.waitForTimeout(400);
    }
    await shot("9-cart");
    const cart = await page.locator("body").textContent();
    for (const expected of ["1 × 白咖啡 3合1", "1 × Sayur-sayuran", "1 × Sarung"]) {
      if (!cart.includes(expected)) problems.push(`the cart is missing ${expected}`);
    }
    if ((await page.getByTestId("send-to-kitchen").count()) > 0)
      problems.push("the retail cart offers to send to the kitchen");

    // Checkout in cash: the receipt has no table and no channel line.
    await page.getByTestId("charge").last().click();
    await page.getByTestId("checkout-open-shift").click();
    await page.getByTestId("opening-float").fill("100");
    await page.getByTestId("open-shift").click();
    await page.getByTestId("close-shift").waitFor();
    await page.getByTestId("shift-done").click();
    await page.getByText(/^Exact /).click();
    await page.getByTestId("receipt").waitFor();
    await shot("10-receipt");
    const receipt = await page.getByTestId("receipt").textContent();
    for (const unwanted of ["Retail", "Table"]) {
      if (receipt.includes(unwanted)) problems.push(`the retail receipt says ${unwanted}`);
    }
    for (const expected of ["Sarung", "SR8", "K1-T1-0001"]) {
      if (!receipt.includes(expected)) problems.push(`the retail receipt is missing ${expected}`);
    }

    // The register in Malay and Chinese.
    for (const [language, prompt, placeholder] of [
      ["Bahasa Melayu", "Masukkan PIN anda", "Cari atau imbas"],
      ["简体中文", "输入 PIN", "搜索或扫描"],
    ]) {
      await page.reload();
      await page.getByText(language, { exact: true }).click();
      await page.getByText(prompt).waitFor({ timeout: 30_000 });
      await pin(page);
      await page.getByPlaceholder(placeholder).waitFor();
      await shot(`11-register-${language === "简体中文" ? "zh" : "ms"}`);
      await visible(page, "custom-amount").click();
      await page.getByTestId("price-amount").waitFor();
      await page.waitForTimeout(500);
      await shot(`12-custom-amount-${language === "简体中文" ? "zh" : "ms"}`);
    }
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await shot("failed").catch(() => {});
  }
  await context.close();
  return problems.length > 0 ? `${name}: ${problems.join("; ")}` : null;
}

/** A back office session on the hub, made by its first-run setup (ADR 0020). */
export async function backOffice(hubUrl) {
  let cookie = "";
  const call = async (method, path, body) => {
    const response = await fetch(`${hubUrl}${path}`, {
      method,
      headers: {
        "x-openkedai-api": "2",
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(cookie && { cookie }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return text ? JSON.parse(text) : {};
  };
  await call("POST", "/api/setup", {
    setupCode: SETUP_CODE,
    shop: {
      name: "Kedai Besar",
      taxRegistrationNumber: null,
      pricing: "inclusive",
      serviceChargeBasisPoints: 0,
    },
    owner: { name: "Ah Seng", pin: "1234", email: "ahseng@example.my", password: "kicap-manis-1" },
    sampleMenu: false,
  });
  return call;
}

async function importItems(office, from, to) {
  const csv = productsCsv(from, to);
  const preview = await office("POST", "/api/admin/products/import/preview", { csv });
  if (preview.summary.create !== to - from) {
    throw new Error(`the import planned ${JSON.stringify(preview.summary)}`);
  }
  await office("POST", "/api/admin/products/import", { csv, fingerprint: preview.fingerprint });
}

/** Joins the hub as a new device; true once the register shows. */
export async function joinHub(page, url, code, name) {
  await page.goto(url);
  await page.getByText("Set up your shop").waitFor({ timeout: 30_000 });
  await page.getByTestId("setup-join").click();
  await page.getByTestId("join-address").fill(url.replace(/\/$/, ""));
  await page.getByTestId("join-code").fill(code);
  await page.getByTestId("join-device-name").fill(name);
  await page.getByTestId("join-submit").click();
  await page.getByText("Enter your PIN").waitFor({ timeout: 60_000 });
  await pin(page);
  await visible(page, "register-search").waitFor({ timeout: 30_000 });
}

/**
 * A tablet joins with the first items, then the rest arrive by sync, as a back office import
 * reaches devices in a shop: the web build's expo-sqlite times out one long synchronous call
 * (it spins a fixed count), which a whole big catalog at joining can hit on a busy machine.
 */
async function bigCatalog(browser, { url, hubUrl, shots }) {
  const problems = [];
  const timings = [];
  const applied = [];
  const office = await backOffice(hubUrl);
  await office("PATCH", "/api/admin/outlet", { registerMode: "retail" });
  const first = Math.min(BIG_CATALOG, 300);
  await importItems(office, 0, first);
  const devices = [];
  // One device: two pulling at once on a busy machine ran over the web build's limit.
  for (const [name, width, height] of SIZES.slice(0, 1)) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
    const shot = (step) => page.screenshot({ path: join(shots, `${name}-big-${step}.png`) });
    try {
      for (let attempt = 1; ; attempt++) {
        try {
          await joinHub(
            page,
            url,
            (await office("POST", "/api/admin/pairing")).code,
            `Till ${width}`,
          );
          break;
        } catch (error) {
          if (attempt === 2) throw error;
          console.log(`${name}: joining again after "${error.message.split("\n")[0]}"`);
        }
      }
      devices.push({ name, context, page, shot });
    } catch (error) {
      problems.push(`${name}: ${error.message.split("\n")[0]}`);
      await shot("failed").catch(() => {});
      await context.close();
    }
  }
  // The rest in steps the web build applies within its limit, each waited for on every device.
  const arrived = async (page, sku) => {
    const search = visible(page, "register-search");
    for (let tries = 0; ; tries++) {
      await search.fill(sku);
      if (await page.locator('[data-testid^="result-"]:visible').count()) return;
      if (tries === 150) throw new Error(`${sku} never arrived`);
      await page.waitForTimeout(1000);
    }
  };
  try {
    for (let from = first; from < BIG_CATALOG; from += STEP) {
      const to = Math.min(BIG_CATALOG, from + STEP);
      await importItems(office, from, to);
      for (const { page } of devices) await arrived(page, `R-${to}`);
    }
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
  }
  for (const { name, context, page, shot } of devices) {
    try {
      const search = visible(page, "register-search");
      await search.fill("");
      await visible(page, "product-Biskut kelapa 1").waitFor();
      await shot("1-register");
      for (const query of ["biskut", "milo 12", "咖啡", "kicap 29", "R-1999", "teh"]) {
        timings.push(await timedSearch(page, query));
      }
      await search.fill("咖啡");
      await visible(page, "result-白咖啡 3合1 3").waitFor();
      await shot("2-search");
      // An exact code from the import adds its item.
      await search.fill("0406000000013");
      await search.press("Enter");
      await page.waitForTimeout(400);
      await shot("3-scanned");
      await page.getByTestId("staff-menu").click();
      await page.getByTestId("settings").click();
      await page.getByText("Hub", { exact: true }).click();
      const line = page.getByTestId("hub-catalog-apply");
      await line.waitFor({ timeout: 30_000 });
      applied.push(`${name}: ${await line.textContent()}`);
      await shot("4-hub");
    } catch (error) {
      problems.push(`${name}: ${error.message.split("\n")[0]}`);
      await shot("failed").catch(() => {});
    }
    await context.close();
  }
  if (timings.length > 0) {
    const sorted = [...timings].sort((a, b) => a - b);
    console.log(
      `retail: ${BIG_CATALOG} items, keystroke to results: median ${sorted[Math.floor(sorted.length / 2)].toFixed(0)} ms, slowest ${sorted.at(-1).toFixed(0)} ms (${timings.map((t) => t.toFixed(0)).join(", ")})`,
    );
    if (sorted.at(-1) > 1000) problems.push(`a search took ${sorted.at(-1).toFixed(0)} ms`);
  }
  if (applied.length > 0) console.log(`retail: ${applied.join("; ")}`);
  return problems.length > 0 ? `retail big catalog: ${problems.join("; ")}` : null;
}

/** Runs the retail smoke; returns failure messages (empty when it passed). */
export async function retailSmoke({ browser, dist, shots, port = 8094, hubPort = 8095 }) {
  const app = new URL("..", import.meta.url).pathname;
  const hubData = mkdtempSync(join(tmpdir(), "openkedai-smoke-retail-hub-"));
  const hub = spawn("node", [join(app, "..", "server", "dist", "main.js")], {
    env: {
      ...process.env,
      PORT: String(hubPort),
      OPENKEDAI_HOST: "127.0.0.1",
      OPENKEDAI_DATA_DIR: hubData,
      OPENKEDAI_SETUP_CODE: SETUP_CODE,
      OPENKEDAI_MDNS: "off",
      OPENKEDAI_HUB_NAME: "Retail hub",
      OPENKEDAI_LOG_LEVEL: "warn",
    },
    stdio: "inherit",
  });
  const server = serve(dist, port, hubPort);
  // The hub answers /health once it is listening.
  for (let tries = 0; tries < 100; tries++) {
    const up = await fetch(`http://127.0.0.1:${hubPort}/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (up) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const url = `http://localhost:${port}/`;
  const failures = [];
  try {
    // SMOKE_RETAIL_BIG_ONLY=1 skips to the big catalog, while working on it.
    for (const [name, width, height] of process.env.SMOKE_RETAIL_BIG_ONLY ? [] : SIZES) {
      // expo-sqlite's web build can time out a synchronous call on a busy machine: retry once.
      const first = await single(browser, { url, shots, name, width, height });
      if (!first) continue;
      console.log(`${name}: retrying after "${first}"`);
      const second = await single(browser, { url, shots, name, width, height });
      if (second) failures.push(second);
    }
    const big = await bigCatalog(browser, {
      url,
      hubUrl: `http://127.0.0.1:${hubPort}`,
      shots,
    }).catch((error) => `retail big catalog: ${error.message.split("\n")[0]}`);
    if (big) failures.push(big);
  } finally {
    server.close();
    hub.kill();
    rmSync(hubData, { recursive: true, force: true });
  }
  if (failures.length === 0) console.log("retail: done");
  return failures;
}

// Alone: reuse the web build and the server build from the last full run.
if (import.meta.url === `file://${process.argv[1]}`) {
  const app = new URL("..", import.meta.url).pathname;
  const dist = join(app, ".smoke", "web");
  const dark = process.env.SMOKE_SCHEME === "dark";
  const shots = join(app, ".smoke", "screens", ...(dark ? ["dark"] : []));
  if (!existsSync(dist))
    throw new Error("No .smoke/web: run pnpm --filter @openkedai/pos smoke:web first");
  mkdirSync(shots, { recursive: true });
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch();
  if (dark) {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = (options = {}) => newContext({ colorScheme: "dark", ...options });
  }
  const failures = await retailSmoke({ browser, dist, shots });
  await browser.close();
  if (failures.length > 0) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
}

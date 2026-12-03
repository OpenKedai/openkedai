/**
 * Smoke test of the POS app in a browser, at tablet and phone sizes: exports the
 * web build, serves it, then sets up a shop, logs in, rings up V1 (Nasi Lemak
 * and Teh Tarik, dine-in), opens a shift from checkout (which offers no way to pay
 * until then), pays cash, checks the receipt, and closes
 * the shift with a Z-report. Clocks in and out (`web-smoke-hours.mjs`). Then hub mode against a real hub (ADR 0019): a
 * tablet moves its shop to the hub, a phone joins with a pairing code, and an
 * order held on the phone shows up live on the tablet; the tablet's owner signs
 * in to the back office with a code from the POS, and removes the phone, which
 * stops syncing and says so. Payments (M12): a payment type the owner adds, asking for the
 * card's last 4 digits, and a card reader through the hub against the Stripe emulator,
 * paid while the phone waits. Tables, seats, a split bill and a refund are in
 * `web-smoke-tables.mjs`; QR orders accepted and rejected in `web-smoke-guest.mjs`; the retail
 * register (search, scans, prices at the till, a 1,000-item catalog) in `web-smoke-retail.mjs`;
 * items sold by weight (weight sheet, scale labels, a part-weight refund, a split) in
 * `web-smoke-weighed.mjs`; the till's quantities, price check, receipt scans and labels in
 * `web-smoke-till.mjs`; the customer display from the till in `web-smoke-display.mjs`. The main
 * flow runs again with the device in dark at a tablet and a phone size (`dark-*` screenshots), and
 * chooses the theme in Settings (`web-smoke-theme.mjs`); `SMOKE_SCHEME=dark` runs every part with
 * the device in dark. Screenshots of every step go to `.smoke/`. For machines without iOS or Android simulators; it is not a
 * substitute for testing on devices.
 *
 *   pnpm --filter @openkedai/pos smoke:web
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { displaySmoke } from "./web-smoke-display.mjs";
import { GUEST_PUBLIC_URL, guestFlow } from "./web-smoke-guest.mjs";
import { hoursFlow } from "./web-smoke-hours.mjs";
import { retailSmoke } from "./web-smoke-retail.mjs";
import { stockSmoke } from "./web-smoke-stock.mjs";
import { tablesFlow } from "./web-smoke-tables.mjs";
import { themeFlow } from "./web-smoke-theme.mjs";
import { tillSmoke } from "./web-smoke-till.mjs";
import { weighedSmoke } from "./web-smoke-weighed.mjs";

const app = new URL("..", import.meta.url).pathname;
const dist = join(app, ".smoke", "web");
const shots = join(app, ".smoke", "screens");
// SMOKE_PORT_BASE moves every port (base to base + 11), for two checkouts smoking at once.
const portBase = Number(process.env.SMOKE_PORT_BASE ?? 8090);
const port = portBase;
// The hub runs on its own port; the static server forwards /api to it, so the web
// build reaches it on its own origin (a real device talks to the hub directly).
const hubPort = portBase + 1;
const setupCode = "SMKE-2345";
const sizes = [
  ["ipad-11-landscape", 1194, 834],
  ["android-10-tablet", 1280, 800],
  ["aio-15-6", 1920, 1080],
  ["iphone-6-1", 390, 844],
  ["android-phone-6-5", 412, 915],
  // The whole flow again with the device in dark, at a tablet's and a phone's size.
  ["dark-ipad-11-landscape", 1194, 834, "dark"],
  ["dark-iphone-6-1", 390, 844, "dark"],
];
// SMOKE_SCHEME=dark runs every part of the smoke with the device in dark (screenshots of every
// screen in dark, for a look over them); the default is light, with the two dark runs above.
const deviceScheme = process.env.SMOKE_SCHEME === "dark" ? "dark" : "light";

rmSync(join(app, ".smoke"), { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
execFileSync("npx", ["expo", "export", "--platform", "web", "--output-dir", dist], {
  cwd: app,
  stdio: "inherit",
  env: { ...process.env, CI: "1" },
});

// The hub serves the back office too, so build both.
execFileSync("pnpm", ["--filter", "@openkedai/server", "--filter", "@openkedai/web", "build"], {
  cwd: app,
  stdio: "inherit",
});
const hubData = mkdtempSync(join(tmpdir(), "openkedai-smoke-hub-"));
// Stripe for the card reader (ADR 0027): the emulator the server's tests use, over HTTP.
const stripePort = portBase + 2;
const { stripeEmulator } = await import("../../server/src/payments/stripe-emulator.ts");
const stripe = stripeEmulator();
const stripeServer = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([key, value]) => [key, String(value)]),
  );
  const answer = stripe.handle(
    request.method,
    request.url,
    headers,
    Buffer.concat(chunks).toString(),
  );
  response.writeHead(answer.status, { "content-type": "application/json" });
  response.end(JSON.stringify(answer.json));
}).listen(stripePort, "127.0.0.1");
// A plugin with a payment type, a required order field and a receipt block (ADR 0018).
mkdirSync(join(hubData, "plugins"));
writeFileSync(
  join(hubData, "plugins", "smoke.mjs"),
  `export default ${JSON.stringify({
    id: "smoke",
    name: "Smoke",
    version: "1.0.0",
    apiVersion: 1,
    contributes: {
      tenders: [{ id: "grabpay", name: "GrabPay", method: "ewallet", reference: "optional" }],
      orderFields: [
        { id: "pager", label: "Pager", type: "number", required: true, print: { receipt: true } },
      ],
      receiptBlocks: [
        { id: "survey", text: "Rate us", qr: "https://example.my/r/{receiptNumber}" },
      ],
    },
  })};\n`,
);
const hub = spawn("node", [join(app, "..", "server", "dist", "main.js")], {
  env: {
    ...process.env,
    PORT: String(hubPort),
    OPENKEDAI_HOST: "127.0.0.1",
    OPENKEDAI_DATA_DIR: hubData,
    OPENKEDAI_SETUP_CODE: setupCode,
    OPENKEDAI_MDNS: "off",
    OPENKEDAI_HUB_NAME: "Smoke hub",
    // QR ordering needs an https:// address (ADR 0028); the test opens codes on the hub's port.
    OPENKEDAI_PUBLIC_URL: `${GUEST_PUBLIC_URL},http://localhost:${port}`,
    OPENKEDAI_LOG_LEVEL: "warn",
    // The Stripe plugin, switched on from the environment as a self-hoster could.
    OPENKEDAI_STRIPE_API_URL: `http://127.0.0.1:${stripePort}`,
    OPENKEDAI_PLUGIN_STRIPE_ENABLED: "true",
    OPENKEDAI_PLUGIN_STRIPE_SECRET_KEY: stripe.key,
    OPENKEDAI_PLUGIN_STRIPE_READER_ID: "tmr_emulator",
  },
  stdio: "inherit",
});

/** The visible one: screens left behind in the navigation stack keep their test ids. */
const visible = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();

const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" };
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
  // expo-sqlite on the web needs cross-origin isolation.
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
// The live WebSocket: pass the upgrade through untouched.
server.on("upgrade", (request, socket, head) => {
  const upstream = connect(hubPort, "127.0.0.1", () => {
    const headers = Object.entries(request.headers).map(([key, value]) => `${key}: ${value}`);
    upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n${headers.join("\r\n")}\r\n\r\n`);
    upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
/** Text drawn in pure black on a dark screen, found at the parts' screenshots. */
const blackInDark = [];
if (deviceScheme === "dark") {
  // Every context the parts open: the device in dark unless a part chose otherwise, and each
  // screenshot also looks for text in pure black (a style that names no colour).
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options = {}) => {
    const context = await newContext({ colorScheme: "dark", ...options });
    const newPage = context.newPage.bind(context);
    context.newPage = async () => {
      const page = await newPage();
      const screenshot = page.screenshot.bind(page);
      page.screenshot = async (shotOptions) => {
        const image = await screenshot(shotOptions);
        const black = await blackText(page).catch(() => []);
        if (black.length)
          blackInDark.push(`black text at ${shotOptions?.path}: ${black.join(", ")}`);
        return image;
      };
      return page;
    };
    return context;
  };
}
const failures = [];
for (const [name, width, height, scheme] of sizes) {
  // expo-sqlite's web build can time out a synchronous call on a busy machine
  // (it spins a fixed count rather than waiting a fixed time), so retry once.
  // Native builds call SQLite directly and don't have this problem.
  const first = await run(name, width, height, scheme);
  if (!first) continue;
  console.log(`${name}: retrying after "${first}"`);
  const second = await run(name, width, height, scheme);
  if (second) failures.push(second);
}

/** Up to five visible texts drawn in pure black (a style that names no colour). */
function blackText(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("div, span, input")]
      .filter((node) => {
        const own = [...node.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        const text = own || (node.tagName === "INPUT" && node.value);
        if (!text || getComputedStyle(node).color !== "rgb(0, 0, 0)") return false;
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      })
      .slice(0, 5)
      .map((node) => JSON.stringify((node.value || node.textContent).trim().slice(0, 30))),
  );
}

/** Runs the flow at one size; returns a failure message, or null. */
/** Each label's button shows it whole (no ellipsis), all at one font size. */
async function checkLabels(page, problems, labels, what, where) {
  const sizes = new Set();
  for (const label of labels) {
    // The first: Settings → Shop also offers "Shop" as a kind of register, below the tabs.
    const text = page
      .getByRole("button", { name: label, exact: true })
      .first()
      .getByText(label, { exact: true });
    const seen = await text.evaluate((node) => ({
      cut: node.scrollWidth > node.clientWidth + 1,
      size: getComputedStyle(node).fontSize,
    }));
    if (seen.cut) problems.push(`the ${what} "${label}" is cut off${where}`);
    sizes.add(seen.size);
  }
  if (sizes.size > 1) problems.push(`${what}s drawn at ${[...sizes].join(", ")}${where}`);
}

/** Each Settings tab's label fits its tab and all are the same font size. */
async function checkSettingsTabs(page, problems, where = "") {
  const tabs = [
    "Shop",
    "Menu",
    "Tables",
    "Payments",
    "Staff",
    "Printers",
    "Scanner",
    "Shifts",
    "Hub",
    "Language",
  ];
  await checkLabels(page, problems, tabs, "Settings tab", where);
}

/**
 * The register's channels are whole and the same size, the table field shows its placeholder,
 * and no button in the top bar runs off the screen.
 */
async function checkTopBar(page, problems, channels, where) {
  await checkLabels(page, problems, channels, "channel", where);
  const { width } = page.viewportSize();
  for (const button of await page.getByTestId("register-header").getByRole("button").all()) {
    const box = await button.boundingBox();
    if (box && box.x + box.width > width + 1) {
      problems.push(`the top bar's "${await button.textContent()}" runs off the screen${where}`);
    }
  }
  const field = await page.getByTestId("table-number").evaluate((input) => {
    const style = getComputedStyle(input);
    const context = document.createElement("canvas").getContext("2d");
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    // From the box, not clientWidth: Chromium now leaves an input's padding out of clientWidth.
    const room =
      input.getBoundingClientRect().width -
      Number.parseFloat(style.borderLeftWidth) -
      Number.parseFloat(style.borderRightWidth) -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    return {
      placeholder: input.placeholder,
      cut: context.measureText(input.placeholder).width > room,
    };
  });
  if (field.cut) problems.push(`the table number field cuts off "${field.placeholder}"${where}`);
}

async function run(name, width, height, scheme = deviceScheme) {
  const problems = [];
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  const shot = async (step) => {
    await page.screenshot({ path: join(shots, `${name}-${step}.png`) });
    // In dark, text with no colour of its own falls back to the browser's black: unreadable.
    if (scheme === "dark") {
      const black = await blackText(page);
      if (black.length) problems.push(`black text in dark at ${step}: ${black.join(", ")}`);
    }
  };
  try {
    await page.goto(`http://localhost:${port}/`);
    await page.getByText("Set up your shop").waitFor({ timeout: 30_000 });
    await shot("1-setup");
    await page.getByTestId("setup-outlet-name").fill("Kedai Kopi Aminah");
    await page.getByTestId("setup-owner-name").fill("Aminah");
    await page.getByTestId("setup-pin").fill("1234");
    await page.getByTestId("setup-sst").fill("W10-1808-32000123");
    await page.getByTestId("setup-start").click();
    await page.getByText("Enter your PIN").waitFor();
    await shot("2-login");
    for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
    await page.getByTestId("product-Nasi Lemak").waitFor();
    await page.getByTestId("table-number").fill("12");
    await shot("3-register");
    await page.getByTestId("product-Nasi Lemak").click();
    await page.getByTestId("item-add").click();
    await page.getByTestId("product-Teh Tarik").click();
    await page.getByText("Kurang manis").click();
    await shot("4-item");
    await page.getByTestId("item-add").click();
    await page.waitForTimeout(300);
    await shot("5-order");
    if (width < 768) {
      await page.getByTestId("view-cart").click();
      await page.waitForTimeout(400);
      await shot("5b-order-sheet");
    }
    await page.getByTestId("charge").last().click();
    // No shift yet: checkout asks for one and offers no way to pay until it's open.
    await page.getByTestId("checkout-open-shift").waitFor();
    if (await page.getByText(/^Exact /).count())
      problems.push("checkout offers payment with no shift");
    await shot("6a-checkout-no-shift");
    await page.getByTestId("checkout-open-shift").click();
    await page.getByTestId("opening-float").fill("200");
    await shot("2b-open-shift");
    await page.getByTestId("open-shift").click();
    await page.getByTestId("close-shift").waitFor();
    await page.getByTestId("shift-done").click();
    await page.getByText("Cash due (rounded)").waitFor();
    await shot("6-checkout");
    await page.getByText(/^Exact /).click();
    await page.getByTestId("receipt").waitFor();
    await shot("7-receipt");
    const receipt = await page.getByTestId("receipt").textContent();
    for (const expected of ["RM18.68", "RM18.70", "K1-T1-0001", "Table 12"]) {
      if (!receipt.includes(expected)) problems.push(`receipt is missing ${expected}`);
    }

    // Data survives a restart: reloading lands on the PIN pad, not setup.
    await page.reload();
    await page.getByText("Enter your PIN").waitFor({ timeout: 30_000 });

    // Staff hours (ADR 0034), from the PIN pad and the register.
    await hoursFlow(page, { shot, problems });

    // Languages (ADR 0021): the PIN pad switches at once, and the device remembers it.
    await page.getByText("简体中文").click();
    await page.getByText("输入 PIN").waitFor();
    for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
    await page.getByText("未结订单（0）", { exact: true }).waitFor();
    await shot("7b-register-chinese");
    await page.reload();
    await page.getByText("输入 PIN").waitFor({ timeout: 30_000 });

    // The register's top bar in Malay, whose labels are the longest: the channels and the table
    // field are whole ("Makan di sini" and "Penghantaran" were squeezed, "Tiada meja" cut off).
    await page.getByText("Bahasa Melayu", { exact: true }).click();
    await page.getByText("Masukkan PIN anda").waitFor();
    for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
    await page.getByTestId("table-number").waitFor();
    await shot("7c-register-malay");
    const channels = ["Makan di sini", "Bungkus", "Penghantaran"];
    await checkTopBar(page, problems, channels, " in Malay");
    if (name === "ipad-11-landscape") {
      await page.setViewportSize({ width: 834, height: 1194 });
      await page.waitForTimeout(300);
      await shot("7d-register-malay-portrait");
      await checkTopBar(page, problems, channels, " in Malay, portrait");
      await page.setViewportSize({ width, height });
    }
    await page.reload();
    await page.getByText("Masukkan PIN anda").waitFor({ timeout: 30_000 });
    await page.getByText("English", { exact: true }).click();
    await page.getByText("Enter your PIN").waitFor();

    for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
    await page.getByTestId("product-Nasi Lemak").waitFor();
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("settings").click();
    await page.getByText("Outlet code (on receipts)").waitFor();
    await shot("8-settings-shop");
    // Every Settings tab is drawn whole and at one size ("Language" was squeezed on the iPad).
    await checkSettingsTabs(page, problems);
    if (name === "ipad-11-landscape") {
      await page.setViewportSize({ width: 834, height: 1194 });
      await page.waitForTimeout(300);
      await shot("8b-settings-portrait");
      await checkSettingsTabs(page, problems, " in portrait");
      await page.setViewportSize({ width, height });
    }
    // Light, Dark or Same as the device, at a tablet's size in each theme.
    if (name.endsWith("ipad-11-landscape"))
      await themeFlow(page, { shot, problems, device: scheme });
    await page.getByText("Menu", { exact: true }).click();
    await page.getByText("Add item").waitFor();
    await shot("9-settings-menu");
    await page.getByText("Shifts", { exact: true }).click();
    await page.getByTestId("blind-close").waitFor();
    await shot("9b-settings-shifts");
    // Payments (M12): a payment type for the bank's card terminal, asking for the last 4 digits.
    await page.getByText("Payments", { exact: true }).click();
    await page.getByText("Add payment type").click();
    await page.getByTestId("tender-name").fill("Maybank card");
    await page.getByText("Required", { exact: true }).nth(1).click();
    await shot("9c-payment-type");
    await page.getByTestId("tender-save").click();
    await page.getByText("Maybank card").waitFor();

    // Printers: add a kitchen printer, then the register offers "Send to kitchen".
    await page.getByText("Printers", { exact: true }).click();
    await page.getByText("Add printer").click();
    await page.getByTestId("printer-name").fill("Kitchen");
    await page.getByTestId("printer-host").fill("192.168.1.51");
    await page.getByTestId("printer-role-kitchen").click();
    await page.getByTestId("printer-save").click();
    await page.getByText("192.168.1.51:9100").waitFor();
    // No printer on the web: the test page fails and the job explains why in plain words.
    await page.getByTestId("printer-test-Kitchen").click();
    await page.getByText(/This device can't print to this printer/).waitFor();
    await shot("10-printers");
    await page.getByText("Back", { exact: true }).click();
    await page.getByTestId("product-Roti Canai").click();
    await page.getByTestId("item-add").click();
    if (width < 768) await page.getByTestId("view-cart").click();
    await page.getByTestId("send-to-kitchen").last().waitFor();
    await page.waitForTimeout(400); // let the order sheet finish sliding in
    await shot("11-send-to-kitchen");
    await page.getByTestId("send-to-kitchen").last().click();
    await page.waitForTimeout(500);
    if ((await page.getByTestId("send-to-kitchen").count()) > 0)
      problems.push("items still unsent after sending");

    // Paid on the bank's terminal: the cashier picks the payment type and types the last 4.
    await page.getByTestId("charge").last().click();
    await page.getByText("Other", { exact: true }).click();
    await page.getByTestId("pay-other").waitFor();
    await page.getByTestId("tender-last4").fill("42");
    await page.getByText("Enter exactly 4 digits.").waitFor();
    await page.getByTestId("tender-last4").fill("4242");
    await shot("11b-pay-maybank");
    await page.getByTestId("pay-other").click();
    await page.getByTestId("receipt").waitFor();
    if (!(await page.getByTestId("receipt").textContent()).includes("Maybank card"))
      problems.push("receipt is missing Maybank card");
    // A fresh start, so the screens left behind in the navigation stack go.
    await page.reload();
    await page.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
    for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();

    // Shift: cash out, then count and close; the Z-report has V1's sale and the card one.
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("shift").click();
    await page.getByTestId("report-X").waitFor();
    await page.getByTestId("cash-out").click();
    await page.getByTestId("movement-amount").fill("12.50");
    await page.getByTestId("movement-reason").fill("Ice");
    await page.getByTestId("movement-record").click();
    await page.getByText("-12.50").waitFor();
    await page.getByTestId("movement-record").waitFor({ state: "detached" });
    await shot("12-shift");
    await page.getByTestId("close-shift").click();
    // Typed rather than filled: a fill while the sheet slides in can miss React's onChange.
    await page.getByTestId("counted-cash").click();
    await page.keyboard.type("206.20"); // 200 + 18.70 - 12.50
    await page.getByText("Over (+) / short (-)").waitFor();
    await shot("13-count");
    await page.getByTestId("confirm-close-shift").click();
    await page.getByTestId("report-Z").waitFor();
    await page.getByTestId("confirm-close-shift").waitFor({ state: "detached" });
    await shot("14-z-report");
    const z = await page.getByTestId("report-Z").textContent();
    for (const expected of [
      "Z-REPORT",
      "RM21.58",
      "RM21.60",
      "18.70",
      "Maybank card (1)",
      "206.20",
      "Shift #1",
    ]) {
      if (!z.includes(expected)) problems.push(`Z-report is missing ${expected}`);
    }
    await tablesFlow(page, { shot, problems, narrow: width < 768 });
  } catch (error) {
    const onScreen = await page
      .locator("body")
      .textContent()
      .catch(() => "");
    problems.push(
      error.message.split("\n")[0],
      ...(onScreen.match(/Something went wrong.*/g) ?? []),
    );
    await shot("failed");
  }
  await context.close();
  if (problems.length === 0) console.log(`${name}: done`);
  return problems.length > 0 ? `${name}: ${problems.join("; ")}` : null;
}
let hubAttempt = 0;
const hubFailure = (await runHub()) && (await runHub()); // one retry, as above
if (hubFailure) failures.push(hubFailure);
// The retail register (ADR 0038), with a hub of its own.
failures.push(
  ...(await retailSmoke({ browser, dist, shots, port: portBase + 4, hubPort: portBase + 5 })),
);
// Items sold by weight (ADR 0039), on single-device shops served by this run's web server.
failures.push(...(await weighedSmoke({ browser, url: `http://localhost:${port}/`, shots })));
// The till's screens (ADR 0042): quantities, price check, receipt scans, labels on a virtual printer.
failures.push(
  ...(await tillSmoke({
    browser,
    url: `http://localhost:${port}/`,
    shots,
    printerPort: portBase + 7,
  })),
);
// The customer display (ADR 0041) from the till, with a hub of its own.
failures.push(
  ...(await displaySmoke({ browser, dist, shots, port: portBase + 8, hubPort: portBase + 9 })),
);
// Stock at the till (ADR 0040), with a hub of its own.
failures.push(
  ...(await stockSmoke({ browser, dist, shots, port: portBase + 10, hubPort: portBase + 11 })),
);

/** Hub mode: a tablet moves its shop to the hub, a phone joins, and an order shows up live. */
async function runHub() {
  hubAttempt += 1;
  const problems = [];
  const counter = await browser.newContext({ viewport: { width: 1194, height: 834 } });
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const tablet = await counter.newPage();
  const mobile = await phone.newPage();
  for (const page of [tablet, mobile])
    page.on("pageerror", (error) => problems.push(error.message));
  const shot = (page, step) => page.screenshot({ path: join(shots, `hub-${step}.png`) });
  let officePage;
  try {
    await tablet.goto(`http://localhost:${port}/`);
    await tablet.getByText("Set up your shop").waitFor({ timeout: 30_000 });
    await tablet.getByTestId("setup-outlet-name").fill("Kedai Kopi Aminah");
    await tablet.getByTestId("setup-owner-name").fill("Aminah");
    await tablet.getByTestId("setup-pin").fill("1234");
    await tablet.getByTestId("setup-sst").fill("W10-1808-32000123");
    await tablet.getByTestId("setup-start").click();
    await tablet.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
    for (const digit of "1234") await tablet.getByTestId(`pin-${digit}`).click();
    await tablet.getByTestId("staff-menu").waitFor();
    await tablet.getByTestId("staff-menu").click();
    await tablet.getByTestId("settings").click();
    await tablet.getByText("Hub", { exact: true }).click();
    await tablet.getByTestId("hub-address").fill(`http://localhost:${port}`);
    await tablet.getByTestId("hub-setup-code").fill(setupCode);
    await shot(tablet, "1-move");
    await tablet.getByTestId("hub-move").click();
    await tablet.getByText("Connected to Smoke hub").waitFor({ timeout: 15_000 });
    await tablet.getByText("Up to date").waitFor({ timeout: 15_000 });
    await tablet.getByText("Live updates on").waitFor({ timeout: 15_000 });
    await shot(tablet, "2-connected");
    await tablet.getByTestId("hub-pair").click();
    await tablet.getByTestId("hub-pair-qr").waitFor();
    const code = (await tablet.getByTestId("hub-pair-code").textContent()).replace("Code ", "");
    await shot(tablet, "3-pair");

    await mobile.goto(`http://localhost:${port}/`);
    await mobile.getByText("Set up your shop").waitFor({ timeout: 30_000 });
    await mobile.getByTestId("setup-join").click();
    await mobile.getByTestId("join-address").fill(`http://localhost:${port}`);
    await mobile.getByTestId("join-code").fill(code);
    await mobile.getByTestId("join-device-name").fill("Waiter phone");
    await shot(mobile, "4-join");
    await mobile.getByTestId("join-submit").click();
    // The owner's PIN came from the hub with the rest of the shop.
    await mobile.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
    for (const digit of "1234") await mobile.getByTestId(`pin-${digit}`).click();
    await mobile.getByTestId("product-Nasi Lemak").waitFor({ timeout: 15_000 });
    await mobile.getByTestId("product-Nasi Lemak").click();
    await mobile.getByTestId("item-add").click();
    await mobile.getByTestId("view-cart").click();
    await mobile.getByText("Hold").last().click();
    await shot(mobile, "5-held-on-phone");

    // The tablet sees the phone's open order without being touched.
    await tablet.getByText("Back", { exact: true }).click();
    await tablet.getByText("Open orders (1)").waitFor({ timeout: 15_000 });
    await shot(tablet, "6-live-on-tablet");

    // The phone sells with the plugin's items: a required pager number, GrabPay, a receipt block.
    // Hold closed the phone's cart sheet, so the register is showing.
    await mobile.getByTestId("staff-menu").click();
    await mobile.getByTestId("shift").click();
    await mobile.getByTestId("opening-float").fill("100");
    await mobile.getByTestId("open-shift").click();
    await mobile.getByTestId("close-shift").waitFor();
    await mobile.getByTestId("shift-done").click();
    await mobile.getByTestId("product-Teh Tarik").click();
    await mobile.getByTestId("item-add").click();
    await mobile.getByTestId("view-cart").click();
    await mobile.getByTestId("charge").last().click();
    await mobile.getByText("Fill in before payment: Pager").waitFor();
    await shot(mobile, "7-needs-pager");
    await mobile.getByTestId("checkout-details").click();
    await mobile.getByTestId("field-smoke:pager").click();
    await mobile.keyboard.type("7");
    await mobile.getByTestId("fields-save").click();
    await mobile.getByTestId("checkout-details").waitFor({ state: "detached" });
    await mobile.getByText("Other", { exact: true }).click();
    await mobile.getByText("GrabPay", { exact: true }).click();
    await mobile.getByTestId("pay-other").waitFor();
    await shot(mobile, "8-grabpay");
    await mobile.getByTestId("pay-other").click();
    await mobile.getByTestId("receipt").waitFor();
    const receipt = await mobile.getByTestId("receipt").textContent();
    for (const expected of ["GrabPay", "Pager: 7", "Rate us"]) {
      if (!receipt.includes(expected)) problems.push(`receipt is missing ${expected}`);
    }
    await shot(mobile, "9-receipt");

    // A card reader through the hub (ADR 0027): the phone waits while the customer taps.
    await mobile.getByTestId("new-order").click();
    await visible(mobile, "product-Teh Tarik").click();
    await visible(mobile, "item-add").click();
    await visible(mobile, "view-cart").click();
    await visible(mobile, "charge").click();
    await visible(mobile, "checkout-details").click();
    await visible(mobile, "field-smoke:pager").click();
    await mobile.keyboard.type("8");
    await visible(mobile, "fields-save").click();
    await mobile.getByText("Other", { exact: true }).locator("visible=true").first().click();
    await mobile.getByText("Card reader", { exact: true }).locator("visible=true").first().click();
    await visible(mobile, "pay-start").click();
    await mobile.getByText("Ask the customer to tap or insert their card on the reader.").waitFor();
    await shot(mobile, "9b-card-reader-waiting");
    stripe.present("tmr_emulator");
    await visible(mobile, "receipt").waitFor({ timeout: 15_000 });
    if (!(await visible(mobile, "receipt").textContent()).includes("Card reader"))
      problems.push("receipt is missing the card reader");
    await shot(mobile, "9c-card-reader-paid");

    // The back office (M7): the tablet's owner gets a sign-in code, and the phone's sale is there.
    await tablet.getByTestId("staff-menu").click();
    await tablet.getByTestId("settings").click();
    await tablet.getByText("Hub", { exact: true }).click();
    await tablet.getByTestId("hub-back-office").click();
    const signInCode = (await tablet.getByTestId("hub-back-office-code").textContent()).trim();
    await shot(tablet, "10-back-office-code");
    const officeContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const office = await officeContext.newPage();
    officePage = office;
    office.on("pageerror", (error) => problems.push(error.message));
    // The hub serves the back office itself, at its own address.
    await office.goto(`http://127.0.0.1:${hubPort}/code`);
    await office.getByLabel("Code from the POS").fill(signInCode);
    await office.getByLabel("Your email").fill(`aminah+${Date.now()}@example.my`);
    await office.getByLabel(/Choose a password/).fill("kopi-o-kosong");
    await office.getByRole("button", { name: "Continue" }).click();
    await office.getByRole("heading", { name: "Reports" }).waitFor();
    await office.getByText("GrabPay").first().waitFor({ timeout: 15_000 });
    await office.screenshot({ path: join(shots, "hub-11-back-office.png"), fullPage: true });
    // QR orders: accepted on the tablet, rejected on the phone (ADR 0028).
    await guestFlow({ office, tablet, mobile, shot, problems, hubPort });
    await officeContext.close();

    // The tablet removes the phone, which stops syncing and says so.
    await tablet.getByTestId("hub-devices").click();
    await tablet.getByTestId("hub-device-remove-T2").click();
    await tablet.getByTestId("hub-device-confirm-T2").click();
    await tablet.getByText("Removed", { exact: true }).waitFor();
    await shot(tablet, "12-removed");
    // From the receipt back to the register (the QR orders step may have left it there already).
    const newOrder = mobile.locator('[data-testid="new-order"]:visible');
    if (await newOrder.count()) await newOrder.first().click();
    const removedBadge = mobile.locator(`[data-testid="hub-offline"]:visible`);
    await removedBadge.waitFor({ timeout: 15_000 });
    if (!(await removedBadge.textContent()).includes("Removed from hub")) {
      problems.push("the phone's register doesn't say it was removed");
    }
    await removedBadge.click();
    await mobile.getByTestId("hub-removed").waitFor();
    await shot(mobile, "13-removed-on-phone");
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await shot(tablet, `failed-${hubAttempt}-tablet`).catch(() => {});
    await shot(mobile, `failed-${hubAttempt}-phone`).catch(() => {});
    if (officePage) await shot(officePage, `failed-${hubAttempt}-back-office`).catch(() => {});
  }
  await counter.close();
  await phone.close();
  if (problems.length === 0) console.log("hub: done");
  return problems.length > 0 ? `hub: ${problems.join("; ")}` : null;
}

await browser.close();
server.close();
stripeServer.close();
hub.kill();
rmSync(hubData, { recursive: true, force: true });

console.log(`Screenshots: ${shots}`);
failures.push(...new Set(blackInDark));
if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("Web smoke test passed");

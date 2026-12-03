/**
 * Smoke test of the back office in a browser, against the real server build:
 * a manager sets up a new shop in the setup wizard, pairs a POS device with the
 * code from the pairing page, edits the menu, staff and settings, and sees the
 * device's sale in the reports and its staff's hours (smoke-hours.mjs); then removes the device, which stops being let
 * in. Then a kitchen screen pairs, shows a waiter's order, keeps a bump across a reload,
 * and says when the hub goes away. Last, QR ordering (smoke-guest.mjs): a guest's phone orders and
 * the order reaches the kitchen display; a customer display follows a till (smoke-display.mjs);
 * then the shop sells goods (smoke-retail.mjs): codes on
 * items, a 2,000-row import and the export. Devices are played by plain HTTP calls, as the POS app makes them. Runs
 * at laptop and phone sizes, then at the laptop size again in dark; screenshots go to `.smoke/`.
 *
 *   pnpm --filter @openkedai/web smoke
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monotonicFactory } from "ulid";
import { displayFlow } from "./smoke-display.mjs";
import { GUEST_PUBLIC_URL, guestFlow } from "./smoke-guest.mjs";
import { hoursFlow } from "./smoke-hours.mjs";
import { retailFlow } from "./smoke-retail.mjs";
import { consoleErrors, watchPage } from "./smoke-watch.mjs";

const web = new URL("..", import.meta.url).pathname;
const root = join(web, "..", "..");
const shots = join(web, ".smoke");
// SMOKE_WEB_PORT moves the hub (default 8095) and, 18 above it, the pretend MyInvois: the POS
// smoke uses 8090 to 8095 by default, so two smokes on one machine need one moved.
const port = Number(process.env.SMOKE_WEB_PORT ?? 8095);
const base = `http://127.0.0.1:${port}`;
const setupCode = "SMKE-2345";
// A pretend MyInvois (scripts/myinvois-emulator.ts), for sending e-invoices.
const myInvoisPort = port + 18;
// The last run is the laptop's in dark (the device's colour scheme), the customer display chosen
// Dark too; the light laptop run's kitchen screen follows the device (light), the phone's keeps
// its default (dark).
const sizes = [
  ["laptop", 1366, 850, "light", { "openkedai.kds.theme": "system" }],
  ["phone", 390, 844, "light", {}],
  ["dark", 1366, 850, "dark", { "openkedai.display.theme": "dark" }],
];

rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
execFileSync("pnpm", ["--filter", "@openkedai/web", "--filter", "@openkedai/server", "build"], {
  cwd: root,
  stdio: "inherit",
});

const { chromium } = createRequire(import.meta.url)("playwright");
const myInvois = spawn(
  "node",
  [join(root, "scripts", "myinvois-emulator.ts"), String(myInvoisPort)],
  {
    stdio: "ignore",
  },
);
const browser = await chromium.launch();
const failures = [];
for (const [name, width, height, colorScheme, stored] of sizes) {
  const problem = await run(name, width, height, colorScheme, stored);
  if (problem) failures.push(`${name}: ${problem}`);
}
await browser.close();
myInvois.kill();
if (consoleErrors.length > 0) {
  console.log(`Console errors (not failures):\n${consoleErrors.join("\n")}`);
}

if (failures.length > 0) {
  console.error(`Back office smoke test failed:\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`Back office smoke test passed. Screenshots in ${shots}`);

/** Starts a fresh hub, runs the whole flow at one size; returns a failure message, or null. */
async function run(name, width, height, colorScheme, stored) {
  const data = mkdtempSync(join(tmpdir(), "openkedai-web-smoke-"));
  let hub = startServer(data);
  const problems = [];
  // Reduced motion: a screenshot never catches a dialog halfway through fading in.
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: "reduce",
    colorScheme,
  });
  // Theme choices kept in this browser (src/lib/theme.ts), set before any page runs, and the
  // theme as the first frame is drawn (themeChoice checks it).
  await context.addInitScript((choices) => {
    for (const [key, value] of Object.entries(choices)) localStorage.setItem(key, value);
    requestAnimationFrame(() => {
      window.firstFrameTheme = document.documentElement.dataset.theme ?? null;
    });
  }, stored);
  const page = await context.newPage();
  await watchPage(page, "back office", problems);
  page.on("dialog", (dialog) => dialog.accept());
  // Animations off, so a dialog isn't caught half faded in; `{ fullPage: false }` for dialogs.
  const shot = (step, options = {}) =>
    page.screenshot({
      path: join(shots, `${name}-${step}.png`),
      fullPage: true,
      animations: "disabled",
      ...options,
    });
  const nav = async (label, menu = "Menu") => {
    if (width < 1024) await page.getByRole("button", { name: menu, exact: true }).click();
    await page.getByRole("link", { name: label, exact: true }).click();
  };
  try {
    await waitForHub();
    await page.goto(base);
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    await shot("01-sign-in");

    // The setup wizard.
    await page.getByRole("link", { name: "Set up a new shop" }).click();
    await page.getByLabel("Setup code").fill("WRNG-CODE");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByText("That setup code is wrong.").waitFor();
    await page.getByLabel("Setup code").fill(setupCode);
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Shop name").fill("Kedai Kopi Aminah");
    await page.getByLabel("SST registration number").fill("W10-1808-32000123");
    await shot("02-setup-shop");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Your name").fill("Aminah");
    await page.getByLabel("POS PIN (4–8 digits)").fill("1234");
    await page.getByLabel("Email").fill("aminah@example.my");
    await page.getByLabel(/Choose a password/).fill("kopi-o-kosong");
    await page.getByRole("button", { name: "Next" }).click();
    await shot("03-setup-menu");
    await page.getByRole("button", { name: "Create the shop" }).click();

    // Straight to pairing: the device joins with the code from the page.
    await page.getByRole("dialog", { name: "Pair a POS device" }).waitFor();
    const code = (await page.getByTestId("pairing-code").textContent()).trim();
    await shot("04-pair");
    const device = await call("POST", "/api/devices/pair", { code, deviceName: "Counter" });
    if (device.deviceCode !== "T1") problems.push(`device code ${device.deviceCode}`);
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("cell", { name: "Counter" }).waitFor();
    await shot("05-devices");

    // Menu: a new item reaches the device's catalog.
    await nav("Menu");
    await page.getByRole("cell", { name: "Nasi Lemak" }).waitFor();
    await shot("06-menu");
    await page.getByRole("button", { name: "Add item" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("Laksa Penang");
    await dialog.getByRole("textbox", { name: /^Price/ }).fill("9.50");
    await shot("07-add-item");
    await dialog.getByRole("button", { name: "Save" }).click();
    await page.getByRole("cell", { name: "Laksa Penang" }).waitFor();
    const catalog = await call("GET", "/api/catalog", undefined, device.deviceToken);
    const mee = catalog.rows.products.find((row) => row.name === "Laksa Penang");
    if (mee?.price !== 950) {
      problems.push(
        `the device didn't get the new item: ${catalog.rows.products.map((row) => `${row.name} ${row.price}`).join(", ")}`,
      );
    }

    // Tables: an area and a table reach the device's catalog.
    await nav("Tables");
    await page.getByText("No tables yet.", { exact: false }).waitFor();
    await page.getByRole("button", { name: "Add area" }).click();
    await page.getByRole("dialog").getByLabel("Area name").fill("Indoor");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.getByRole("heading", { name: "Indoor" }).waitFor();
    await page.getByRole("button", { name: "Add table" }).first().click();
    await page.getByRole("dialog").getByLabel("Table", { exact: true }).fill("5");
    await page.getByRole("dialog").getByLabel("Seats").fill("2");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.getByRole("button", { name: "5", exact: true }).waitFor();
    await shot("07b-tables");
    const floor = await call("GET", "/api/catalog", undefined, device.deviceToken);
    if (!floor.rows.tables?.some((row) => row.name === "5" && row.seats === 2)) {
      problems.push("the device didn't get the new table");
    }

    // Staff and settings.
    await nav("Staff");
    await page.getByRole("button", { name: "Add staff" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Ali");
    await page.getByRole("dialog").getByLabel("PIN").fill("5678");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.getByRole("cell", { name: "Ali" }).waitFor();
    await shot("08-staff");
    await nav("Shop settings");
    await page.getByLabel("Footer").fill("Terima kasih!");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Saved", { exact: true }).waitFor();
    await shot("09-settings");

    // The device sells V1 for cash; the reports show it.
    const pushed = await call(
      "POST",
      "/api/events",
      { events: saleEvents(device) },
      device.deviceToken,
    );
    if (pushed.inserted !== 5) problems.push(`sale not stored: ${JSON.stringify(pushed.rejected)}`);
    await nav("Reports");
    await page.getByText("RM18.68").first().waitFor();
    const text = await page.locator("main").textContent();
    for (const expected of ["RM18.70", "SR6", "Nasi Lemak", "Cash"]) {
      if (!text.includes(expected)) problems.push(`report is missing ${expected}`);
    }
    await shot("10-reports");
    const today = new Date().toLocaleDateString("en-CA");
    const csv = await page.evaluate(
      async (path) => (await fetch(path)).text(),
      `/api/admin/export/orders.csv?from=${today}&to=${today}`,
    );
    if (!csv.includes("K1-T1-0001") || !csv.includes("18.68"))
      problems.push("CSV export is missing the sale");

    // Staff hours (ADR 0034): the device's clock-ins, and a fix for a missing clock-out.
    await hoursFlow({ page, device, call, nav, shot, problems, firstSeq: 5 });

    // Removing the device: it is refused with a reason from then on.
    await nav("Devices");
    await page.getByRole("button", { name: "Counter" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await page.getByText("Removed", { exact: true }).waitFor();
    await shot("11-removed");
    const refused = await fetch(`${base}/api/catalog`, {
      headers: { authorization: `Bearer ${device.deviceToken}` },
    });
    const reason = (await refused.json()).error;
    if (refused.status !== 401 || !/removed/.test(reason))
      problems.push(`removed device got ${refused.status} ${reason}`);

    // Signing out and in again.
    if (width < 1024) await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    await page.getByLabel("Email").fill("aminah@example.my");
    await page.getByLabel("Password").fill("kopi-o-kosong");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("heading", { name: "Reports" }).waitFor();

    // Languages (ADR 0021): switching needs no reload, and the hub answers in the same language.
    await nav("Account");
    await page.evaluate(() => {
      window.stillTheSamePage = true;
    });
    await page.getByLabel("Language").selectOption("zh-Hans");
    await page.getByRole("heading", { name: "账户" }).waitFor();
    if (!(await page.evaluate(() => window.stillTheSamePage)))
      problems.push("switching language reloaded the page");
    if ((await page.evaluate(() => document.documentElement.lang)) !== "zh-Hans")
      problems.push("the page's lang didn't follow the language");
    await page.getByLabel("当前密码").fill("not-my-password");
    await page.getByLabel("新密码").fill("teh-tarik-kurang-manis");
    await page.getByRole("button", { name: "更改密码" }).click();
    await page.getByText("当前密码错误").waitFor();
    await shot("12-chinese");
    await nav("店铺设置", "导航");
    await page.getByLabel("第二语言").selectOption("ms");
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await page.getByText("已保存").waitFor();
    await shot("13-receipt-languages");
    const outlet = await page.evaluate(async () => (await fetch("/api/admin/outlet")).json());
    if (outlet.outlet.receiptSecondLanguage !== "ms")
      problems.push(`second receipt language is ${outlet.outlet.receiptSecondLanguage}`);
    await nav("账户", "导航");
    await page.getByLabel("语言").selectOption("en");
    await page.getByRole("heading", { name: "Account" }).waitFor();
    await themeChoice(page, colorScheme, problems);

    // Payments (M12): a payment type for the bank's terminal, and where card readers are set up.
    await nav("Payments");
    await page.getByText("No payment types of your own yet.").waitFor();
    await page.getByRole("button", { name: "Add payment type" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Maybank card");
    await page.getByRole("dialog").getByLabel("Card's last 4 digits").selectOption("required");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.getByRole("button", { name: "Maybank card" }).waitFor();
    await page.getByText("Approval code: Don't ask · Last 4 digits: Required").waitFor();
    await shot("13b-payments");
    const tenders = await page.evaluate(async () => (await fetch("/api/admin/tenders")).json());
    if (tenders.tenders[0]?.last4 !== "required") problems.push("payment type not saved");

    // E-invoicing: the business details a MyInvois e-invoice names as the supplier. The
    // wizard left no phone, which the page points out until Shop settings has one.
    // Save appears in the save bar once something changes.
    await nav("E-invoicing");
    await page.getByLabel("Registered name").fill("Kedai Kopi Aminah Sdn. Bhd.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Required.").first().waitFor();
    await page.getByText("Add a phone number of 8 to 20 digits", { exact: false }).waitFor();
    await page.getByLabel("Tax identification number (TIN)").fill("c12345678900");
    await page.getByLabel("Registration number").fill("202001234567");
    await page.getByLabel("MSIC code").fill("56302");
    if ((await page.getByLabel("Business activity").inputValue()) !== "Coffee shops")
      problems.push("the MSIC code didn't fill in the business activity");
    await page.getByLabel("Address line 1").fill("12 Jalan Bunga Raya");
    await page.getByLabel("City").fill("Kuala Lumpur");
    await page.getByLabel("Postcode").fill("50250");
    await page.getByLabel("State").selectOption("14");
    await shot("13c-einvoice");
    await page.evaluate(async () => {
      await fetch("/api/admin/outlet", {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-openkedai-api": "2" },
        body: JSON.stringify({ phone: "03-1234 5678" }),
      });
    });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("These details are ready for e-invoices.").waitFor();
    const business = await page.evaluate(async () => (await fetch("/api/admin/business")).json());
    if (business.profile?.tin !== "C12345678900") problems.push("business details not saved");
    // Sending (ADR 0029): off until the shop's MyInvois keys are in Plugins, then last month can
    // be sent from here. This new shop sold nothing last month.
    await page.getByText("Sending is off.", { exact: false }).waitFor();
    await page.evaluate(async () => {
      await fetch("/api/plugins/myinvois/settings", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-openkedai-api": "2" },
        body: JSON.stringify({
          client_id: "myinvois-emulator-id",
          client_secret: "myinvois-emulator-secret",
        }),
      });
    });
    await page.reload();
    await page.getByRole("button", { name: "Send now" }).click();
    await page.getByText("There were no sales to send that month.").waitFor();
    await shot("13d-einvoice-sending");

    // The kitchen display (ADR 0026): a station, a screen paired with a code, a waiter's
    // order on it within moments, a bump that survives a reload, and the hub going away.
    await nav("Kitchen");
    await page.getByText("No stations yet.", { exact: false }).waitFor();
    await page.getByRole("button", { name: "Add station" }).click();
    await page.getByRole("dialog").getByLabel("Station name").fill("Grill");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.getByRole("button", { name: "Grill" }).waitFor();
    await shot("14-kitchen");
    const pairingCode = async () => {
      await page.getByRole("link", { name: "Get a pairing code" }).click();
      const value = (await page.getByTestId("pairing-code").textContent()).trim();
      await page.getByRole("button", { name: "Close" }).click();
      await nav("Kitchen");
      return value;
    };
    const waiter = await call("POST", "/api/devices/pair", {
      code: await pairingCode(),
      deviceName: "Waiter",
    });
    const kds = await context.newPage();
    await watchPage(kds, "kds", problems);
    kds.on("dialog", (dialog) => dialog.accept());
    await kds.setViewportSize({ width: Math.max(width, 1024), height: 768 });
    const kdsShot = (step) =>
      kds.screenshot({ path: join(shots, `${name}-${step}.png`), fullPage: true });
    await kds.goto(`${base}/kds`);
    await kds.getByTestId("kds-code").fill(await pairingCode());
    await kdsShot("15-kds-pair");
    await kds.getByRole("button", { name: "Pair" }).click();
    await kds.getByTestId("kds-station").filter({ hasText: "Grill" }).click();
    await kds.getByText("No tickets.", { exact: false }).waitFor();
    const sent = Date.now();
    await call(
      "POST",
      "/api/events",
      { events: kitchenEvents(waiter, "kds-1") },
      waiter.deviceToken,
    );
    await kds.getByTestId("kds-ticket").first().waitFor();
    if (Date.now() - sent > 1500) problems.push(`the ticket took ${Date.now() - sent} ms`);
    await kds.getByText("Mee Goreng").waitFor();
    await kdsShot("16-kds-ticket");
    await kds.getByTestId("kds-bump").first().click();
    await kds.getByText("No tickets.", { exact: false }).waitFor();
    await kds.reload();
    await kds.getByTestId("kds-tab-done").click();
    await kds.getByTestId("kds-recall").first().waitFor();
    await kdsShot("17-kds-done");
    await kds.getByTestId("kds-tab-cook").click();

    // The hub goes away: the screen says so; back, it shows what came in meanwhile.
    await stopServer(hub);
    await kds.getByTestId("kds-offline").waitFor({ timeout: 15_000 });
    await kdsShot("18-kds-offline");
    hub = startServer(data);
    await waitForHub();
    await call(
      "POST",
      "/api/events",
      { events: kitchenEvents(waiter, "kds-2") },
      waiter.deviceToken,
    );
    await kds.getByTestId("kds-status").and(kds.locator("[data-status=live]")).waitFor({
      timeout: 20_000,
    });
    await kds.getByTestId("kds-ticket").first().waitFor({ timeout: 10_000 });
    await kdsShot("19-kds-back");

    await guestFlow({
      colorScheme,
      page,
      nav,
      shot,
      call,
      base,
      shots,
      name,
      problems,
      waiter,
      kds,
      kdsShot,
    });

    // The customer display (ADR 0041, smoke-display.mjs), following the waiter's phone as a till.
    // Every state at five sizes and in three languages once, in the laptop run.
    await displayFlow({
      colorScheme,
      stored,
      chromium,
      page,
      nav,
      shot,
      call,
      base,
      shots,
      name,
      problems,
      till: { ...waiter, name: "Waiter" },
      stopHub: () => stopServer(hub),
      startHub: async () => {
        hub = startServer(data);
        await waitForHub();
      },
      matrix: name === "laptop",
    });

    // Selling goods (ADR 0038, smoke-retail.mjs): last, since the shop becomes a Shop.
    await retailFlow({ page, nav, shot, problems, width, height, device: waiter, call });
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
    await shot("error").catch(() => {});
  } finally {
    await context.close();
    await stopServer(hub);
    rmSync(data, { recursive: true, force: true });
  }
  return problems.length > 0 ? problems.join("; ") : null;
}

/**
 * The theme (src/lib/theme.ts): choosing one switches at once without a reload, a reload shows
 * it from the first frame (public/theme.js), and "Same as the device" follows the device again.
 */
async function themeChoice(page, colorScheme, problems) {
  const other = colorScheme === "dark" ? "light" : "dark";
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? null);
  const surface = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const before = await surface();
  await page.getByLabel("Theme").selectOption(other);
  if ((await theme()) !== other) problems.push(`choosing ${other} set data-theme ${await theme()}`);
  if ((await surface()) === before) problems.push(`choosing ${other} didn't change the page`);
  // The first frame after a reload already has it (public/theme.js), before the page's modules.
  await page.reload();
  const first = await page.evaluate(() => window.firstFrameTheme);
  if (first !== other) problems.push(`after a reload the first frame had data-theme ${first}`);
  await page.getByRole("heading", { name: "Account" }).waitFor();
  await page.getByLabel("Theme").selectOption("system");
  if ((await theme()) !== null) problems.push("Same as the device left a data-theme");
  if ((await surface()) !== before) problems.push("Same as the device didn't follow the device");
}

/** The built server on `port`, with its data in `data`. */
function startServer(data) {
  return spawn("node", [join(root, "apps", "server", "dist", "main.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      OPENKEDAI_HOST: "127.0.0.1",
      OPENKEDAI_DATA_DIR: data,
      OPENKEDAI_SETUP_CODE: setupCode,
      OPENKEDAI_MDNS: "off",
      // QR ordering needs an https:// address (ADR 0028); the test opens its codes on `base`.
      OPENKEDAI_PUBLIC_URL: `${GUEST_PUBLIC_URL},${base}`,
      OPENKEDAI_LOG_LEVEL: "warn",
      OPENKEDAI_MYINVOIS_API_URL: `http://127.0.0.1:${myInvoisPort}`,
    },
    stdio: "inherit",
  });
}

async function stopServer(hub) {
  if (hub.exitCode !== null) return;
  hub.kill();
  await new Promise((resolve) => hub.once("exit", resolve));
}

/** Calls the hub as a device does, speaking hub API 2 (ADR 0038; version 1 gets 426). */
async function call(method, path, body, token) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "x-openkedai-api": "2",
      ...(body && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${json.error}`);
  return json;
}

async function waitForHub() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/health`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The hub didn't start");
}

/** A takeaway order sent to the kitchen, as a waiter's phone writes it. */
function kitchenEvents(device, orderId) {
  const ulid = monotonicFactory();
  let seq = Number(orderId.replace(/\D/g, "")) * 10;
  const event = (type, payload) => ({
    id: ulid(),
    type,
    schemaVersion: 1,
    tenantId: device.tenantId,
    outletId: device.outletId,
    deviceId: device.deviceId,
    staffId: "smoke-staff",
    orderId,
    deviceSeq: ++seq,
    occurredAt: localTime(),
    payload,
  });
  return [
    event("order.opened", {
      channel: "takeaway",
      pricing: "exclusive",
      serviceChargeBasisPoints: 0,
      serviceChargeBase: "before_tax",
    }),
    event("order.item_added", {
      lineId: "l1",
      productId: "mee-goreng",
      name: "Mee Goreng",
      unitPrice: 900,
      quantity: 2,
      modifiers: [],
      note: "Kurang pedas",
      tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
      serviceCharge: false,
    }),
    event("order.sent_to_kitchen", { lineIds: ["l1"] }),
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

/** V1 as a device writes it: Nasi Lemak and Teh Tarik dine-in, paid RM18.70 in cash. */
function saleEvents(device) {
  const occurredAt = localTime();
  const ulid = monotonicFactory();
  let seq = 0;
  const event = (type, payload) => ({
    id: ulid(),
    type,
    schemaVersion: 1,
    tenantId: device.tenantId,
    outletId: device.outletId,
    deviceId: device.deviceId,
    staffId: "smoke-staff",
    orderId: "smoke-order-1",
    deviceSeq: ++seq,
    occurredAt,
    payload,
  });
  const tax = { code: "SR6", kind: "standard", rateBasisPoints: 600 };
  const item = (lineId, productId, name, unitPrice) => ({
    lineId,
    productId,
    name,
    unitPrice,
    quantity: 1,
    modifiers: [],
    tax,
    serviceCharge: true,
  });
  return [
    event("order.opened", {
      channel: "dine_in",
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
      serviceChargeBase: "before_tax",
    }),
    event("order.item_added", item("l1", "nasi-lemak", "Nasi Lemak", 1290)),
    event("order.item_added", item("l2", "teh-tarik", "Teh Tarik", 320)),
    event("order.payment_recorded", {
      paymentId: "p1",
      method: "cash",
      amount: 1870,
      rounding: 2,
      tendered: 2000,
      change: 130,
    }),
    event("order.closed", { receiptNumber: "K1-T1-0001" }),
  ];
}

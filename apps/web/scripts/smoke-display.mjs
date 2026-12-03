import { join } from "node:path";
import { displayStates, LONG_NAME } from "./smoke-display-states.mjs";

/**
 * The customer display in the back office smoke test (ADR 0041): Devices → Add a customer
 * display makes a code for the till; a display page pairs with the link's code and shows the
 * shop's name; states posted through the till's real route (`POST /api/display/state`) appear in
 * turn (order, a long order, cash, card, both QRs, thanks), with the page under the hub's strict
 * Content-Security-Policy; lines keep their places between updates; the customer's language
 * lasts until idle; the hub stopped shows a note and, started again, the till's next state shows;
 * removing the display in the back office sends it back to pairing.
 *
 * With `matrix`, every state is photographed at five sizes in English, Malay and Chinese (and
 * English with Malay beneath, as receipts with a second language print), as
 * `<name>-display-<lang>-<state>-<size>.png`.
 */

/** The policy the hub sends with its pages on the main branch (apps/server/src/security-headers.ts). */
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; " +
  "font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; " +
  "form-action 'self'; frame-ancestors 'none'";

const SIZES = [
  ["1280x800", 1280, 800],
  ["1024x600", 1024, 600],
  ["1920x1080", 1920, 1080],
  ["portrait", 800, 1280],
  ["phone", 390, 844],
];

const LANGUAGES = [
  ["en-ms", "en", "ms"],
  ["en", "en", null],
  ["ms", "ms", null],
  ["zh", "zh-Hans", null],
];

export async function displayFlow({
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
  till,
  stopHub,
  startHub,
  matrix,
}) {
  // The back office: a code for the till.
  await nav("Devices");
  await page.getByRole("button", { name: "Add a customer display" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a customer display" });
  // Every paired device is offered (a kitchen screen too); the smoke picks the waiter's phone.
  await dialog.getByLabel("Which till should it follow?").selectOption({ label: till.name });
  await dialog.getByTestId("display-pairing-code").waitFor();
  const code = (await dialog.getByTestId("display-pairing-code").textContent()).trim();
  await shot("40-display-pairing", { fullPage: false });
  const qrImage = await qrPicture(page);
  await dialog.getByRole("button", { name: "Close" }).click();
  // The shop's static DuitNow QR, for the QR payment (a QR picture of any text will do).
  await page.evaluate(async (image) => {
    await fetch("/api/admin/outlet", {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-openkedai-api": "2" },
      body: JSON.stringify({ duitNowQr: image }),
    });
  }, qrImage);

  // The display: its own browser, under the hub's policy. The policy is added by intercepting
  // the page, which makes Chromium treat it as a public page and refuse its WebSocket to
  // 127.0.0.1 (Local Network Access); a real hub's page is served from the LAN itself.
  const browser = await chromium.launch({
    args: ["--disable-features=LocalNetworkAccessChecks"],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce",
      colorScheme,
    });
    await context.addInitScript((choices) => {
      for (const [key, value] of Object.entries(choices)) localStorage.setItem(key, value);
    }, stored);
    await context.route("**/display*", async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), "content-security-policy": CSP },
      });
    });
    await context.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        window.cspViolations.push(`${event.violatedDirective} ${event.blockedURI}`);
      });
    });
    const display = await context.newPage();
    display.on("pageerror", (error) => problems.push(`display: ${error.message}`));
    display.on("dialog", (dialog) => dialog.accept());
    const displayShot = (step) =>
      display.screenshot({ path: join(shots, `${name}-${step}.png`), animations: "disabled" });
    const screen = (kind) => display.locator(`[data-testid=display-screen][data-screen=${kind}]`);

    await display.goto(`${base}/display#code=${code}`);
    if ((await display.getByTestId("display-code").inputValue()) !== code)
      problems.push("the display didn't take the code from its link");
    if ((await display.evaluate(() => window.location.hash)) !== "")
      problems.push("the pairing code stayed in the display's address");
    await displayShot("41-display-pair");
    await display.getByRole("button", { name: "Pair" }).click();
    await screen("idle").and(display.locator("[data-status=live]")).waitFor();
    await display.getByTestId("display-shop").getByText("Kedai Kopi Aminah").waitFor();

    // Devices lists it as the till's display.
    await page.reload();
    await page.getByText(`Customer display · shows ${till.name}`).waitFor();
    await shot("42-display-listed");

    // A till's states, through the real route.
    let seq = 0;
    const publish = (state) =>
      call(
        "POST",
        "/api/display/state",
        { state: { session: "smoke-till", seq: ++seq, ...state } },
        till.deviceToken,
      );
    const states = displayStates();
    const show = async (key) => {
      const state = states[key];
      const reply = await publish(state.state);
      if (reply.watching !== 1) problems.push(`the hub says ${reply.watching} displays watch`);
      await screen(state.screen).waitFor({ timeout: 5000 });
      await state.ready(display);
    };

    // Lines keep their places: one more line doesn't redraw the others.
    await show("order");
    await display
      .getByTestId("display-line")
      .first()
      .evaluate((line) => {
        line.dataset.kept = "yes";
      });
    await show("orderMore");
    if ((await display.locator("[data-kept=yes]").count()) !== 1)
      problems.push("an update redrew the order's lines");

    // Every state, each in view, at every size and language.
    for (const [lang, language, second] of matrix ? LANGUAGES : [["en-ms", "en", "ms"]]) {
      await setLanguages(page, language, second);
      for (const key of Object.keys(states)) {
        await show(key);
        await display.waitForFunction((tag) => document.documentElement.lang === tag, language);
        for (const [size, width, height] of matrix ? SIZES : SIZES.slice(0, 1)) {
          await display.setViewportSize({ width, height });
          await checkLayout(display, key, `${lang} ${size}`, problems);
          if (key === "orderLong" && !(await display.getByText(LONG_NAME.slice(0, 30)).isVisible()))
            problems.push(`display ${lang} ${size}: the long item name isn't shown`);
          await displayShot(`display-${lang}-${key}-${size}`);
        }
        await display.setViewportSize({ width: 1280, height: 800 });
      }
    }

    // The customer's language lasts for their order, and the shop's is back at idle.
    await setLanguages(page, "en", "ms");
    await show("order");
    await display.getByTestId("display-language").click();
    await display
      .getByRole("dialog", { name: "Language" })
      .getByRole("button", { name: "简体中文" })
      .click();
    await display.getByText("总计").waitFor();
    await displayShot("43-display-customer-chinese");
    await publish(states.idle.state);
    await screen("idle").waitFor();
    await display.waitForFunction(() => document.documentElement.lang !== "zh-Hans");

    // The hub stops: the order stays, with a note; started again, the till's next state shows.
    await show("order");
    await stopHub();
    await display.getByTestId("display-offline").waitFor({ timeout: 20_000 });
    await displayShot("44-display-offline");
    await startHub();
    // Back on the live connection (it retries every few seconds), the till's next state shows.
    await display.locator("[data-status=live]").waitFor({ timeout: 20_000 });
    await show("payCash");
    await display.getByTestId("display-offline").waitFor({ state: "detached", timeout: 20_000 });

    // Removed in the back office: the display goes back to pairing and says why.
    await page.reload();
    await page.getByRole("button", { name: "Customer display", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await display.getByTestId("display-removed").waitFor({ timeout: 10_000 });
    await displayShot("45-display-removed");

    const violations = (await display.evaluate(() => window.cspViolations)).filter(
      // Zod's JIT probe (new Function), caught by Zod; main's pages turn it off (lib/jitless.ts).
      (violation) => !/^script-src eval$/.test(violation),
    );
    if (violations.length > 0) problems.push(`display CSP: ${violations.join(", ")}`);
  } finally {
    await browser.close();
  }
}

/** The shop's receipt languages, which the display follows. */
function setLanguages(page, language, second) {
  return page.evaluate(
    async (body) => {
      await fetch("/api/admin/outlet", {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-openkedai-api": "2" },
        body: JSON.stringify(body),
      });
    },
    { receiptLanguage: language, receiptSecondLanguage: second },
  );
}

/** The pairing dialog's QR code as a PNG `data:` URL. */
function qrPicture(page) {
  return page.evaluate(async () => {
    const svg = document.querySelector("[role=dialog] svg[role=img]");
    const text = new XMLSerializer().serializeToString(svg);
    const image = new Image();
    image.src = `data:image/svg+xml;base64,${btoa(text)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 400;
    canvas.getContext("2d").drawImage(image, 0, 0, 400, 400);
    return canvas.toDataURL("image/png");
  });
}

/** Nothing sideways, and the newest line and the total (or amount due) in view. */
async function checkLayout(display, key, where, problems) {
  const found = await display.evaluate(async () => {
    // The window's resize reaches the page, and its lines scroll, before anything is measured.
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
    const inView = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return (
        box.top >= 0 && box.bottom <= window.innerHeight + 1 && box.right <= window.innerWidth + 1
      );
    };
    return {
      sideways: document.documentElement.scrollWidth > window.innerWidth,
      newest: inView("[data-newest]"),
      total: inView("[data-testid=display-total]"),
      due: inView("[data-testid=display-due]"),
      qr: inView("[data-testid=display-qr]"),
    };
  });
  if (found.sideways) problems.push(`display ${key} ${where}: scrolls sideways`);
  for (const part of ["newest", "total", "due", "qr"]) {
    if (found[part] === false) problems.push(`display ${key} ${where}: ${part} out of view`);
  }
}

/**
 * The browser side of the docs screenshots: one Chromium, a context per screen (the counter
 * tablet, the waiter's phone, the back office, the kitchen display, a guest's phone), each sized
 * like the device, in the shop's time zone and the screenshots' language, with its clock set by
 * the script. The POS and the kitchen display keep their page from shot to shot (they are paired
 * once, like a real device); a guest's phone is new for each shot.
 */
import { createRequire } from "node:module";
import { createTranslator, type Locale, type Translate } from "@openkedai/i18n";
import { sceneNow, TIME_ZONE } from "./clock.ts";
import type { Office } from "./office.ts";
import { HUB_ADDRESS, type Stage } from "./stage.ts";

// Playwright isn't a dependency of anything here (it comes with the machine, as for the smoke
// tests), so its objects are untyped.
// biome-ignore lint/suspicious/noExplicitAny: see above
export type Page = any;
// biome-ignore lint/suspicious/noExplicitAny: see above
type Browser = any;
// biome-ignore lint/suspicious/noExplicitAny: see above
type Context = any;

/** Each kind of screen: its size in CSS pixels, its pixel ratio, and what it stands for. */
export const SCREENS = {
  tablet: { width: 1194, height: 834, scale: 1, app: "pos", what: "11-inch iPad, landscape" },
  phone: { width: 390, height: 844, scale: 2, app: "pos", what: "6.1-inch phone" },
  office: { width: 1280, height: 800, scale: 1, app: "hub", what: "laptop" },
  kds: { width: 1280, height: 800, scale: 1, app: "hub", what: "10-inch tablet, landscape" },
  guest: { width: 390, height: 844, scale: 2, app: "hub", what: "a guest's phone" },
} as const;
export type ScreenName = keyof typeof SCREENS;

/** The browser locale for each language: every app follows the device's language. */
const BROWSER_LOCALE: Record<Locale, string> = { en: "en-MY", ms: "ms-MY", "zh-Hans": "zh-CN" };

export type Screens = {
  /** The screen's page, created (and paired, signed in…) the first time it's asked for. */
  get(name: ScreenName): Promise<Page>;
  /** A page on a new context of this kind, closed after the shot: a fresh device or guest. */
  fresh(name: ScreenName, options?: { theme?: "dark" }): Promise<Page>;
  /** Pages made with `fresh` since the last call; the runner closes them after each shot. */
  closeFresh(): Promise<void>;
  /** Moves every open page's clock to `time`, running on from there. */
  setClock(time: number): Promise<void>;
  close(): Promise<void>;
};

export type ScreenSetup = Partial<Record<ScreenName, (page: Page) => Promise<void>>>;

export async function openScreens(options: {
  stage: Stage;
  lang: Locale;
  setup: ScreenSetup;
}): Promise<Screens> {
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  // The full Chromium, so the POS can treat the shop's LAN address as a secure origin, as an app
  // on a device does (its local database needs one).
  const browser: Browser = await chromium.launch({
    channel: "chromium",
    args: [`--unsafely-treat-insecure-origin-as-secure=${HUB_ADDRESS}`],
  });
  const open = new Map<ScreenName, Page>();
  let fresh: Context[] = [];
  const contexts = new Set<Context>();

  const newPage = async (name: ScreenName, theme?: "dark") => {
    const screen = SCREENS[name];
    const context = await browser.newContext({
      viewport: { width: screen.width, height: screen.height },
      deviceScaleFactor: screen.scale,
      isMobile: name === "phone" || name === "guest",
      hasTouch: name !== "office",
      locale: BROWSER_LOCALE[options.lang],
      timezoneId: TIME_ZONE,
      reducedMotion: "reduce",
      colorScheme: theme ?? "light",
      proxy: {
        server: screen.app === "pos" ? options.stage.proxies.pos : options.stage.proxies.hub,
      },
    });
    contexts.add(context);
    await context.clock.install({ time: sceneNow() });
    const page = await context.newPage();
    page.on("pageerror", (error: Error) => console.warn(`  ${name}: ${error.message}`));
    page.on("dialog", (dialog: { accept(): Promise<void> }) => dialog.accept());
    return { context, page };
  };

  return {
    async get(name) {
      const known = open.get(name);
      if (known) return known;
      const { page } = await newPage(name);
      await options.setup[name]?.(page);
      open.set(name, page);
      return page;
    },
    async fresh(name, options) {
      const { context, page } = await newPage(name, options?.theme);
      fresh.push(context);
      return page;
    },
    async closeFresh() {
      for (const context of fresh) {
        contexts.delete(context);
        await context.close();
      }
      fresh = [];
    },
    async setClock(time) {
      for (const context of contexts) {
        for (const page of context.pages()) await page.clock.setSystemTime(time);
      }
    },
    async close() {
      await browser.close();
    },
  };
}

/** Helpers the manifest's steps use. */
export type Steps = {
  page: Page;
  /** The apps' own words, in the screenshots' language. */
  t: Translate;
  lang: Locale;
  screens: Screens;
  /** The hub as the script calls it, and its back office API signed in as the owner. */
  hubUrl: string;
  office: Office;
};

export function translator(lang: Locale): Translate {
  return createTranslator(lang);
}

/** The visible one: screens left behind in the POS's navigation stack keep their test ids. */
export function visible(page: Page, id: string): Page {
  return page.locator(`[data-testid="${id}"]:visible`).first();
}

/** The POS's PIN pad: types a PIN. */
export async function typePin(page: Page, pin = "1234"): Promise<void> {
  for (const digit of pin) await page.getByTestId(`pin-${digit}`).click();
}

/**
 * Brings a POS page back to the register, signed in as the owner: a reload lands on the PIN pad,
 * so every shot starts from the same place.
 */
export async function posHome(page: Page, pin = "1234"): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    // A reload while the app is still navigating can be aborted: then load it afresh.
    await page.reload().catch(() => page.goto(`${HUB_ADDRESS}/`));
    // On a busy machine the web build's database can time out while it starts ("Sync operation
    // timeout", as in the POS smoke test); a device would be fine, so load it again.
    const failed = page.getByText(/Sync operation timeout/);
    await page.getByTestId("pin-1").or(failed).first().waitFor({ timeout: 60_000 });
    if (!(await failed.count())) break;
    if (attempt === 3) throw new Error("The POS kept timing out while it started");
  }
  await typePin(page, pin);
  await page.getByTestId("staff-menu").waitFor({ timeout: 30_000 });
}

/** Joins the hub from a POS page's first screen, as a new device. */
export async function joinHub(page: Page, code: string, name: string): Promise<void> {
  await page.goto(`${HUB_ADDRESS}/`);
  await page.getByTestId("setup-join").click({ timeout: 60_000 });
  await page.getByTestId("join-address").fill(HUB_ADDRESS);
  await page.getByTestId("join-code").fill(code);
  await page.getByTestId("join-device-name").fill(name);
  await page.getByTestId("join-submit").click();
  await page.getByTestId("pin-1").waitFor({ timeout: 90_000 });
}

/** Opens a section of the POS's Settings (`hub`, `printers`…) from the register. */
export async function posSettings(page: Page, t: Translate, section: string): Promise<void> {
  await page.getByTestId("staff-menu").click();
  await page.getByTestId("settings").click();
  await page.getByText(t("settings.title"), { exact: true }).waitFor();
  await page
    .getByText(t(`settings.${section}` as Parameters<Translate>[0]), { exact: true })
    .first()
    .click();
}

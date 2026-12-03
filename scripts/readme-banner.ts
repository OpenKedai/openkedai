/**
 * The banner at the top of README.md, in a light and a dark version for GitHub's two themes:
 *
 *   .github/assets/banner-light.png   2560×840 (1280×420 drawn at 2x), on the cream surface
 *   .github/assets/banner-dark.png    the same on the dark roast surface, with dark screens
 *
 * Composed in Chromium from the brand: the back office's "Kopi amber" tokens
 * (apps/web/src/theme.css, light and dark), the shopfront mark (apps/web/public/favicon.svg),
 * Plus Jakarta Sans from node_modules (the back office's own copy, no network fonts), the
 * website's headline, and real screens of the POS app in simple device frames:
 *
 *   light   docs/images/en/pos-shop-register.jpg (the counter tablet) and guest-menu.jpg (a
 *           guest's phone), made by `pnpm docs-shots`
 *   dark    the POS smoke test's dark register on a tablet and a phone,
 *           apps/pos/.smoke/screens/dark-ipad-11-landscape-5-order.png and
 *           dark-iphone-6-1-5-order.png, made by `pnpm --filter @openkedai/pos smoke:web`
 *
 * Playwright is not a dependency: like the smoke tests and docs-shots, it uses the copy on the
 * machine (require("playwright") with its Chromium installed). Run it again when the headline,
 * the tokens or the screens change, and look at both images:
 *
 *   node scripts/readme-banner.ts [--dark <dir>] [--out <dir>]
 *
 * `--dark` reads the two dark screens from another folder (same file names); `--out` writes the
 * PNGs somewhere other than .github/assets. The corners outside the rounded card are
 * transparent, so the card sits on GitHub's white and its #0d1117 alike.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";
import { decodePng, encodeIndexed } from "./readme-banner-png.ts";

type Page = {
  setContent(html: string, options: { waitUntil: "load" }): Promise<void>;
  // An expression run in the page (a string, as this package has no DOM types).
  evaluate(expression: string): Promise<unknown>;
  screenshot(options: { omitBackground: boolean }): Promise<Buffer>;
};
type Browser = {
  newPage(options: {
    viewport: { width: number; height: number };
    deviceScaleFactor: number;
  }): Promise<Page>;
  close(): Promise<void>;
};

const root = join(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    dark: { type: "string", default: join(root, "apps/pos/.smoke/screens") },
    out: { type: "string", default: join(root, ".github/assets") },
  },
});

export const WIDTH = 1280;
export const HEIGHT = 420;
const HEADLINE = "The point of sale that keeps selling, even offline";
const SUPPORT = "Free and open source, for Malaysian cafés, restaurants, kiosks and small retail.";

// Tokens from the back office's stylesheet: the first :root block is light, the media query dark.
const css = readFileSync(join(root, "apps/web/src/theme.css"), "utf8");
const darkAt = css.indexOf("prefers-color-scheme: dark");
const token = (name: string, dark: boolean) => {
  const from = dark ? css.slice(darkAt) : css.slice(0, darkAt);
  const value = new RegExp(`--ok-${name}:\\s*(#[0-9a-f]{6})`, "i").exec(from)?.[1];
  if (!value) throw new Error(`no --ok-${name} in apps/web/src/theme.css`);
  return value;
};
const palette = (dark: boolean) => ({
  surface: token("surface", dark),
  ink: token("ink", dark),
  muted: token("muted", dark),
  primary: token("primary", dark),
  border: token("border", dark),
});
// The website's fixed colours: the amber stage behind its screenshots and the device frames.
// Flat, not a gradient: a gradient bands in a 256-colour PNG.
const STAGE = { amber: "#c2620c", glass: "#0b0a09", metal: "#aaa196" };

const mark = [
  ...readFileSync(join(root, "apps/web/public/favicon.svg"), "utf8").matchAll(/<path[^>]*\/>/g),
]
  .map(([path]) => path)
  .join("");

const dataUrl = (file: string) => {
  if (!existsSync(file)) throw new Error(`${file} is missing (see the top of this script)`);
  const type = { ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2" }[extname(file)];
  return `data:${type};base64,${readFileSync(file).toString("base64")}`;
};
const font = dataUrl(
  join(
    root,
    "node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
  ),
);

const screens = {
  light: {
    tablet: join(root, "docs/images/en/pos-shop-register.jpg"),
    phone: join(root, "docs/images/en/guest-menu.jpg"),
  },
  dark: {
    tablet: join(values.dark, "dark-ipad-11-landscape-5-order.png"),
    phone: join(values.dark, "dark-iphone-6-1-5-order.png"),
  },
};

function page(theme: "light" | "dark"): string {
  const c = palette(theme === "dark");
  const shots = screens[theme];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
@font-face { font-family: Jakarta; font-weight: 200 800; src: url(${font}) format("woff2"); }
* { box-sizing: border-box; margin: 0; }
html, body { background: transparent; }
body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; font-family: Jakarta, sans-serif; }
.card { position: absolute; inset: 0; border-radius: 28px; overflow: hidden; background: ${c.surface};
  color: ${c.ink}; box-shadow: inset 0 0 0 1px ${c.border}; }
.copy { position: absolute; left: 64px; top: 44px; bottom: 56px; width: 600px; display: flex;
  flex-direction: column; }
.wordmark { display: flex; align-items: center; gap: 14px; font-size: 38px; font-weight: 700;
  letter-spacing: -0.02em; }
.wordmark svg { width: 46px; height: 46px; fill: ${c.primary}; }
.wordmark svg path { fill: ${c.primary}; }
.kedai { color: ${c.primary}; }
.alpha { margin-left: 6px; padding: 4px 12px; border-radius: 999px; font-size: 17px; font-weight: 700;
  letter-spacing: 0.04em; text-transform: uppercase; color: ${c.primary};
  box-shadow: inset 0 0 0 2px ${c.primary}; }
h1 { margin-top: auto; font-size: 58px; line-height: 1.08; font-weight: 700; letter-spacing: -0.028em;
  text-wrap: balance; }
p { margin-top: 22px; max-width: 540px; font-size: 22px; line-height: 1.4; font-weight: 500;
  color: ${c.muted}; text-wrap: pretty; }
.stage { position: absolute; left: 720px; top: 0; right: 0; bottom: 0; border-radius: 40px 0 0 40px;
  background: ${STAGE.amber}; }
.device { position: absolute; background: ${STAGE.glass};
  box-shadow: 0 0 0 2px ${STAGE.metal}, 0 24px 40px -16px rgb(0 0 0 / 0.45); }
.device img { display: block; width: 100%; }
.tablet { left: 820px; top: 56px; width: 600px; padding: 14px; border-radius: 30px; }
.tablet img { border-radius: 14px; }
/* A top bezel, so the screen's first line isn't cut by the rounded corner. */
.phone { left: 752px; top: 128px; width: 196px; padding: 22px 8px 8px; border-radius: 34px; }
.phone img { border-radius: 8px; }
</style></head><body><div class="card">
<div class="copy">
  <div class="wordmark"><svg viewBox="0 0 32 32" aria-hidden="true">${mark}</svg>
    <span>Open<span class="kedai">Kedai</span></span><span class="alpha">Alpha</span></div>
  <h1>${HEADLINE}</h1>
  <p>${SUPPORT}</p>
</div>
<div class="stage"></div>
<div class="device tablet"><img src="${dataUrl(shots.tablet)}" alt=""></div>
<div class="device phone"><img src="${dataUrl(shots.phone)}" alt=""></div>
</div></body></html>`;
}

mkdirSync(values.out, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const browser: Browser = await chromium.launch();
const tab = await browser.newPage({
  viewport: { width: WIDTH, height: HEIGHT },
  deviceScaleFactor: 2,
});
for (const theme of ["light", "dark"] as const) {
  await tab.setContent(page(theme), { waitUntil: "load" });
  await tab.evaluate("document.fonts.ready.then(() => true)");
  const path = join(values.out, `banner-${theme}.png`);
  // Chromium's PNG is truecolour and large; the same picture in 256 colours is a fifth the size.
  const png = encodeIndexed(decodePng(await tab.screenshot({ omitBackground: true })));
  writeFileSync(path, png);
  console.log(`${path} (${Math.round(png.length / 1024)} KB)`);
}
await browser.close();

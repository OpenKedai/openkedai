/**
 * Makes the launch screen's dark images from the light ones, for a device in dark mode: the
 * same pixels recoloured, the mark and "Kedai" from amber `#B45309` to the dark theme's
 * `#F59E0B`, "Open" from coffee `#2B1A10` to cream `#F5EBDD`, each pixel's transparency kept (so the edges stay smooth).
 *
 *   assets/splash-icon.png  → assets/splash-icon-dark.png   (Android: the mark)
 *   assets/splash-logo.png  → assets/splash-logo-dark.png   (iOS: the mark and the name)
 *
 * Draws with Playwright's Chromium (a canvas, so no image library is needed).
 *
 *   node apps/pos/scripts/make-dark-launch.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const assets = new URL("../assets/", import.meta.url).pathname;
const FILES = ["splash-icon", "splash-logo"];
/** Light colour → dark colour; each pixel takes the dark colour of the light one it's nearest. */
const MAP = [
  [
    [0xb4, 0x53, 0x09],
    [0xf5, 0x9e, 0x0b],
  ],
  [
    [0x2b, 0x1a, 0x10],
    [0xf5, 0xeb, 0xdd],
  ],
];

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
const page = await browser.newPage();
for (const file of FILES) {
  const source = `data:image/png;base64,${readFileSync(`${assets}${file}.png`).toString("base64")}`;
  const png = await page.evaluate(
    async ({ source, map }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] === 0) continue;
        let best = map[0];
        let bestDistance = Number.POSITIVE_INFINITY;
        for (const pair of map) {
          const d = pair[0].reduce((sum, v, k) => sum + (v - px[i + k]) ** 2, 0);
          if (d < bestDistance) [best, bestDistance] = [pair, d];
        }
        [px[i], px[i + 1], px[i + 2]] = best[1];
      }
      context.putImageData(data, 0, 0);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { source, map: MAP },
  );
  writeFileSync(`${assets}${file}-dark.png`, Buffer.from(png, "base64"));
  console.log(`assets/${file}-dark.png`);
}
await browser.close();

/**
 * Makes the POS app's icons from the shopfront mark (the same paths as the back office's
 * favicon.svg and the launch screen), in "Kopi amber" on cream:
 *
 *   assets/icon.png                         iOS and the default icon: 1024², opaque, square
 *                                           corners (iOS rounds them), no alpha channel
 *   assets/android-icon-foreground.png      adaptive icon foreground: the mark inside the
 *                                           safe zone (the inner 66%), transparent around it
 *   assets/android-icon-background.png      adaptive icon background: plain cream
 *   assets/android-icon-monochrome.png      themed icons (Android 13+): the mark in white,
 *                                           which the launcher tints
 *   assets/favicon.png                      the web build's favicon, 48²
 *
 * Draws with Playwright's Chromium (a canvas, so no image library is needed) and writes the PNGs
 * itself. `--preview <dir>` also writes the adaptive icon under a circle and a squircle mask, and
 * the themed icon as a launcher tints it.
 *
 *   node apps/pos/scripts/make-icons.mjs [--preview <dir>]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const assets = new URL("../assets/", import.meta.url).pathname;
const AMBER = "#B45309";
const CREAM = "#FFF8EB";
const WHITE = "#FFFFFF";

/** The mark on a 32-unit grid; its box is x 3–29, y 4–28, centred on (16, 16). */
const MARK = [
  {
    d: "M3 4h26v7a3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0z",
    rule: "nonzero",
  },
  { d: "M5 16h22v12H5zm8 4h6v8h-6z", rule: "evenodd" },
];
/** Half the diagonal of the mark's box, in grid units: what must fit inside a round mask. */
const MARK_RADIUS = Math.hypot(26, 24) / 2;

/**
 * Each icon: its size, background (null: transparent), the mark's colour and how big the mark
 * is, as the share of the icon's width its box's diagonal may take.
 */
const ICONS = [
  // iOS: the mark a little over half the width, on cream, filling the square to the edges.
  { file: "icon.png", size: 1024, background: CREAM, colour: AMBER, diagonal: 0.74, alpha: false },
  // Android masks the 108dp layer to as little as a 66dp circle: keep the whole mark inside it.
  {
    file: "android-icon-foreground.png",
    size: 1024,
    background: null,
    colour: AMBER,
    diagonal: 0.52,
  },
  {
    file: "android-icon-background.png",
    size: 1024,
    background: CREAM,
    colour: null,
    alpha: false,
  },
  {
    file: "android-icon-monochrome.png",
    size: 1024,
    background: null,
    colour: WHITE,
    diagonal: 0.52,
  },
  // A favicon is tiny: the mark as large as the favicon.svg draws it.
  { file: "favicon.png", size: 48, background: null, colour: AMBER, diagonal: 1.1 },
];

const args = process.argv.slice(2);
const previewAt = args.indexOf("--preview");
const previewDir = previewAt >= 0 ? args[previewAt + 1] : undefined;

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
const page = await browser.newPage();
try {
  const drawn = new Map();
  for (const icon of ICONS) {
    const pixels = await page.evaluate(draw, { ...icon, mark: MARK, radius: MARK_RADIUS });
    const rgba = Buffer.from(pixels, "base64");
    drawn.set(icon.file, rgba);
    writeFileSync(join(assets, icon.file), png(icon.size, rgba, icon.alpha !== false));
    console.log(`wrote assets/${icon.file} (${icon.size}²)`);
  }
  if (previewDir) {
    mkdirSync(previewDir, { recursive: true });
    const layer = (file) => drawn.get(file).toString("base64");
    const previews = [
      ["adaptive-circle", "circle", layer("android-icon-background.png"), null],
      ["adaptive-squircle", "squircle", layer("android-icon-background.png"), null],
      // A themed icon (Android 13+): the launcher's own colours, the monochrome layer tinted.
      ["themed-circle", "circle", null, "#1D3B2A"],
    ];
    for (const [name, shape, background, tint] of previews) {
      const pixels = await page.evaluate(masked, {
        shape,
        size: 1024,
        background,
        foreground: layer(tint ? "android-icon-monochrome.png" : "android-icon-foreground.png"),
        tint,
      });
      const file = join(previewDir, `${name}.png`);
      writeFileSync(file, png(1024, Buffer.from(pixels, "base64"), true));
      console.log(`wrote ${file}`);
    }
  }
} finally {
  await browser.close();
}

/** Runs in the page: draws one icon and returns its RGBA pixels as base64. */
function draw({ size, background, colour, diagonal, mark, radius }) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);
  }
  if (colour) {
    const scale = (diagonal * size) / (2 * radius);
    ctx.translate(size / 2, size / 2);
    ctx.scale(scale, scale);
    ctx.translate(-16, -16);
    ctx.fillStyle = colour;
    for (const { d, rule } of mark) ctx.fill(new Path2D(d), rule);
  }
  return toBase64(ctx.getImageData(0, 0, size, size).data);

  function toBase64(bytes) {
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(text);
  }
}

/**
 * Runs in the page: the adaptive icon as a launcher shows it. The 108dp layers are cut to the
 * middle 72dp, then masked to a circle or a squircle, on a grey launcher background.
 */
function masked({ shape, size, background, foreground, tint }) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#5f6368";
  ctx.fillRect(0, 0, size, size);
  const visible = size * (72 / 108);
  ctx.save();
  ctx.beginPath();
  if (shape === "circle") ctx.arc(size / 2, size / 2, visible / 2, 0, 2 * Math.PI);
  else {
    // A superellipse (n = 5), as many launchers draw a squircle.
    const r = visible / 2;
    for (let i = 0; i <= 360; i++) {
      const t = (i * Math.PI) / 180;
      const x = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** (2 / 5) * r + size / 2;
      const y = Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** (2 / 5) * r + size / 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }
  ctx.clip();
  if (tint) {
    ctx.fillStyle = "#C8E6C9";
    ctx.fillRect(0, 0, size, size);
  }
  for (const layer of [background, foreground]) {
    if (!layer) continue;
    const bytes = Uint8ClampedArray.from(atob(layer), (c) => c.charCodeAt(0));
    const scratch = document.createElement("canvas");
    scratch.width = size;
    scratch.height = size;
    const layerCtx = scratch.getContext("2d");
    layerCtx.putImageData(new ImageData(bytes, size, size), 0, 0);
    if (tint && layer === foreground) {
      layerCtx.globalCompositeOperation = "source-in";
      layerCtx.fillStyle = tint;
      layerCtx.fillRect(0, 0, size, size);
    }
    ctx.drawImage(scratch, 0, 0);
  }
  ctx.restore();
  // The 66dp safe circle, for checking by eye.
  ctx.strokeStyle = "rgba(0, 120, 255, 0.6)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, (size * (66 / 108)) / 2, 0, 2 * Math.PI);
  ctx.stroke();
  let text = "";
  const data = ctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < data.length; i += 0x8000) {
    text += String.fromCharCode(...data.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

/** A PNG from RGBA pixels: RGBA (colour type 6), or RGB without the alpha channel (type 2). */
function png(size, rgba, alpha) {
  const channels = alpha ? 4 : 3;
  const rows = Buffer.alloc((size * channels + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * channels + 1);
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const to = row + 1 + x * channels;
      rows[to] = rgba[from];
      rows[to + 1] = rgba[from + 1];
      rows[to + 2] = rgba[from + 2];
      if (alpha) rows[to + 3] = rgba[from + 3];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits per channel
  header[9] = alpha ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

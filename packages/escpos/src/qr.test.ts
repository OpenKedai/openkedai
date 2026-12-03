import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { qrBitmap, qrModules } from "./qr";

describe("qrBitmap", () => {
  it("centres a QR code with a quiet zone in the printable width", () => {
    const bitmap = qrBitmap("https://github.com/OpenKedai/openkedai", 576, 6);
    expect(bitmap.width).toBe(576);
    expect(bitmap.height % 6).toBe(0);
    expect(bitmap.data.length).toBe((576 / 8) * bitmap.height);
    // The first rows are quiet zone (white); the top-left finder pattern is black.
    expect(bitmap.data.subarray(0, 72 * 24).every((byte) => byte === 0)).toBe(true);
    const row = 24 * 72; // first row of modules
    const left = Math.floor((576 - bitmap.height) / 2) + 24;
    expect(bitmap.data[row + (left >> 3)]).not.toBe(0);
  });

  it("decodes back to the data with an independent QR reader", () => {
    const url = "https://myinvois.hasil.gov.my/abc123/share/XYZ";
    const bitmap = qrBitmap(url, 384, 4);
    const rgba = new Uint8ClampedArray(bitmap.width * bitmap.height * 4);
    for (let y = 0; y < bitmap.height; y++) {
      for (let x = 0; x < bitmap.width; x++) {
        const dark = ((bitmap.data[y * (bitmap.width / 8) + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
        rgba.fill(dark ? 0 : 255, (y * bitmap.width + x) * 4, (y * bitmap.width + x) * 4 + 3);
        rgba[(y * bitmap.width + x) * 4 + 3] = 255;
      }
    }
    expect(jsQR(rgba, bitmap.width, bitmap.height)?.data).toBe(url);
  });

  it("grows past a narrow width and pads to whole bytes", () => {
    const bitmap = qrBitmap("x", 10, 3);
    expect(bitmap.width % 8).toBe(0);
    expect(bitmap.width).toBeGreaterThanOrEqual(bitmap.height);
  });
});

describe("qrModules", () => {
  it("gives the module grid with finder patterns in three corners", () => {
    const modules = qrModules("openkedai://pair?c=K7QM2XPA&h=http%3A%2F%2F192.168.1.20%3A8080");
    const size = modules.length;
    expect(size).toBeGreaterThanOrEqual(21);
    expect(modules.every((row) => row.length === size)).toBe(true);
    for (const [row, col] of [
      [0, 0],
      [0, size - 1],
      [size - 1, 0],
    ] as const) {
      expect(modules[row]?.[col]).toBe(true);
    }
    expect(modules[7]?.[7]).toBe(false); // the separator around a finder pattern
  });
});

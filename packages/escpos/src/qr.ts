import qrcode from "qrcode-generator";
import type { Bitmap } from "./builder";

/**
 * A QR code as a 1-bit image `width` dots wide, centred, with a 4-module quiet
 * zone. Printed with `GS v 0`, which works on far more printers than the native
 * `GS ( k` QR command.
 */
export function qrBitmap(data: string, width: number, moduleDots = 6): Bitmap {
  const qr = qrcode(0, "M");
  qr.addData(data, "Byte");
  qr.make();
  const modules = qr.getModuleCount();
  const quiet = 4;
  const side = (modules + quiet * 2) * moduleDots;
  const bitmapWidth = Math.ceil(Math.max(width, side) / 8) * 8;
  const rowBytes = bitmapWidth / 8;
  const left = Math.floor((bitmapWidth - side) / 2) + quiet * moduleDots;
  const top = quiet * moduleDots;
  const data8 = new Uint8Array(rowBytes * side);

  for (let row = 0; row < modules; row++) {
    for (let col = 0; col < modules; col++) {
      if (!qr.isDark(row, col)) continue;
      for (let dy = 0; dy < moduleDots; dy++) {
        const y = top + row * moduleDots + dy;
        for (let dx = 0; dx < moduleDots; dx++) {
          const x = left + col * moduleDots + dx;
          const index = y * rowBytes + (x >> 3);
          data8[index] = (data8[index] ?? 0) | (0x80 >> (x & 7));
        }
      }
    }
  }
  return { width: bitmapWidth, height: side, data: data8 };
}

/** A QR code's modules, `true` for dark, row by row, without a quiet zone (for drawing on screen). */
export function qrModules(data: string): boolean[][] {
  const qr = qrcode(0, "M");
  qr.addData(data, "Byte");
  qr.make();
  const count = qr.getModuleCount();
  return Array.from({ length: count }, (_, row) =>
    Array.from({ length: count }, (_, col) => qr.isDark(row, col)),
  );
}

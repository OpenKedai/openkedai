import type { Align, Bitmap } from "../builder";
import { isWide } from "../text";
import { type Glyph, glyph } from "./font";

export type LineStyle = {
  /** Printable width in dots. */
  dots: number;
  /** Width of one column of the normal font, in dots (12 on most printers). */
  cell: number;
  align: Align;
  bold: boolean;
  /** Character size, as `GS !` sets it: 1–8 times wider and taller. */
  width: number;
  height: number;
};

/** Height of the normal font in dots: 24 on nearly every thermal printer. */
const LINE = 24;
/** How dark a smoothed dot must be to print. Found by eye on Unifont scaled 1.5×. */
const INK = 0.45;

/**
 * A line of text drawn as an image, for printers without a Chinese font
 * (ADR 0021). Glyphs come from Unifont's 16-dot bitmaps, scaled smoothly to
 * the printer's own cell size, so a wide character takes exactly two columns
 * and the layout lines up with text the printer draws itself.
 */
export function renderLine(text: string, style: LineStyle): Bitmap {
  const columnWidth = style.cell * style.width;
  const height = LINE * style.height;
  const chars = [...text].map((char) => {
    const code = char.codePointAt(0) ?? 0x3f;
    const wide = isWide(code);
    return { glyph: glyph(code) ?? glyph(wide ? 0xff1f : 0x3f), columns: wide ? 2 : 1 };
  });
  const textWidth = Math.min(
    style.dots,
    chars.reduce((sum, char) => sum + char.columns * columnWidth, 0),
  );
  const offset =
    style.align === "left"
      ? 0
      : Math.floor((style.dots - textWidth) / (style.align === "center" ? 2 : 1));
  const width = Math.ceil(style.dots / 8) * 8;
  const data = new Uint8Array((width / 8) * height);
  let x = offset;
  for (const char of chars) {
    const boxWidth = char.columns * columnWidth;
    if (x + boxWidth > style.dots) break;
    if (char.glyph) draw(data, width, char.glyph, x, boxWidth, height, style.bold);
    x += boxWidth;
  }
  return { width, height, data };
}

/** Draws a glyph scaled into a box, smoothing with bilinear sampling. */
function draw(
  data: Uint8Array,
  width: number,
  glyph: Glyph,
  left: number,
  boxWidth: number,
  boxHeight: number,
  bold: boolean,
): void {
  const ink = (column: number, row: number) =>
    column < 0 || row < 0 || column >= glyph.width || row >= 16
      ? 0
      : ((glyph.rows[row] ?? 0) >> (15 - column)) & 1;
  const thickness = bold ? Math.max(1, Math.round(boxWidth / 24)) : 0;
  for (let y = 0; y < boxHeight; y++) {
    const sourceY = ((y + 0.5) * 16) / boxHeight - 0.5;
    const top = Math.floor(sourceY);
    const fy = sourceY - top;
    for (let x = 0; x < boxWidth; x++) {
      const sourceX = ((x + 0.5) * glyph.width) / boxWidth - 0.5;
      const leftColumn = Math.floor(sourceX);
      const fx = sourceX - leftColumn;
      const value =
        ink(leftColumn, top) * (1 - fx) * (1 - fy) +
        ink(leftColumn + 1, top) * fx * (1 - fy) +
        ink(leftColumn, top + 1) * (1 - fx) * fy +
        ink(leftColumn + 1, top + 1) * fx * fy;
      if (value < INK) continue;
      // Bold thickens strokes to the right, as printers do.
      for (let extra = 0; extra <= thickness; extra++) {
        const dot = left + x + extra;
        if (dot >= width) continue;
        const index = y * (width / 8) + (dot >> 3);
        data[index] = (data[index] ?? 0) | (0x80 >> (dot & 7));
      }
    }
  }
}

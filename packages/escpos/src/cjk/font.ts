import { inflateSync } from "fflate";
import { FONT_DATA } from "./font.generated";

/** A 16-dot-high glyph: each row's dots in the high bits of a 16-bit number. */
export type Glyph = { width: 8 | 16; rows: Uint16Array };

type Font = {
  /** Code point → glyph number. */
  index: Map<number, number>;
  /** Every glyph's 16 rows, one after another. */
  rows: Uint16Array;
  wide: Uint8Array;
  /** Unicode code point → GBK bytes (as `first << 8 | second`). */
  gbk: Map<number, number>;
};

// The GBK grid, as in scripts/build-cjk-font.ts.
const FIRST = 0x81;
const ROWS = 0xfe - FIRST + 1;
const TRAIL = 0x40;
const CELLS = 0xfe - TRAIL + 1;

let font: Font | undefined;

/**
 * Unpacks the font the first time Chinese is printed: about 22,000 Unifont
 * glyphs (GBK), kept in flat arrays rather than an object each.
 */
function load(): Font {
  if (font) return font;
  const data = inflateSync(decodeBase64(FONT_DATA));
  const byte = (at: number) => data[at] ?? 0;
  const count = byte(0) | (byte(1) << 8) | (byte(2) << 16) | (byte(3) << 24);
  let at = 4;
  const index = new Map<number, number>();
  let code = 0;
  for (let glyph = 0; glyph < count; glyph++) {
    let delta = 0;
    let shift = 0;
    let next: number;
    do {
      next = byte(at++);
      delta |= (next & 0x7f) << shift;
      shift += 7;
    } while (next & 0x80);
    code += delta;
    index.set(code, glyph);
  }
  // A copy, so the unpacked data can be freed.
  const wide = data.slice(at, at + Math.ceil(count / 8));
  at += wide.length;
  const rows = new Uint16Array(count * 16);
  for (let row = 0; row < count * 16; row++) {
    rows[row] = (byte(at + row * 2) << 8) | byte(at + row * 2 + 1);
  }
  at += count * 32;
  const gbk = new Map<number, number>();
  for (let cell = 0; cell < ROWS * CELLS; cell++) {
    const char = byte(at + cell * 2) | (byte(at + cell * 2 + 1) << 8);
    if (!char) continue;
    const bytes = ((FIRST + Math.floor(cell / CELLS)) << 8) | (TRAIL + (cell % CELLS));
    gbk.set(char, bytes);
  }
  font = { index, rows, wide, gbk };
  return font;
}

export function glyph(code: number): Glyph | undefined {
  const { index, rows, wide } = load();
  const number = index.get(code);
  if (number === undefined) return undefined;
  const isWide = ((wide[number >> 3] ?? 0) >> (number & 7)) & 1;
  return { width: isWide ? 16 : 8, rows: rows.subarray(number * 16, number * 16 + 16) };
}

/** The two GBK bytes for a character, or undefined when it has none. */
export function gbk(code: number): [number, number] | undefined {
  const bytes = load().gbk.get(code);
  return bytes === undefined ? undefined : [bytes >> 8, bytes & 0xff];
}

let unicode: Map<number, number> | undefined;

/** The character for two GBK bytes, for reading print jobs back (tests, previews). */
export function fromGbk(first: number, second: number): string | undefined {
  unicode ??= new Map([...load().gbk].map(([code, bytes]) => [bytes, code]));
  const code = unicode.get((first << 8) | second);
  return code === undefined ? undefined : String.fromCodePoint(code);
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 without `atob`, which not every JavaScript engine the app runs on has. */
function decodeBase64(text: string): Uint8Array {
  const lookup = new Uint8Array(128);
  for (let index = 0; index < ALPHABET.length; index++) lookup[ALPHABET.charCodeAt(index)] = index;
  const clean = text.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (let index = 0; index < clean.length; index++) {
    value = ((value << 6) | (lookup[clean.charCodeAt(index)] ?? 0)) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (value >> bits) & 0xff;
    }
  }
  return out;
}

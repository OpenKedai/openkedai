import { CODE128, code128Symbols, type Symbology } from "./barcode";
import { gbk } from "./cjk/font";
import { renderLine } from "./cjk/raster";
import { encodeAscii, isWide, toAscii } from "./text";

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

export type Align = "left" | "center" | "right";
export type Cut = "partial" | "full";

/** A 1-bit image: `width` dots wide (a multiple of 8), rows packed 8 dots per byte, 1 = black. */
export type Bitmap = { width: number; height: number; data: Uint8Array };

/**
 * How lines with Chinese characters print (ADR 0021): as images (any printer),
 * with the printer's own font in GBK (which GB18030 printers read), or not at all ("?").
 */
export type ChineseMode = "image" | "native" | "none";

export type EscPosOptions = {
  chinese?: ChineseMode;
  /** Printable width in dots, for lines drawn as images. */
  dots?: number;
  /** Characters per line in the normal font, for lines drawn as images. */
  columns?: number;
};

/**
 * Builds ESC/POS bytes from a small set of commands that common thermal
 * printers share. Every method returns the builder, so calls chain.
 */
export class EscPos {
  private readonly out: number[] = [];
  private readonly options: Required<EscPosOptions>;
  // What the printer is set to, so lines drawn as images look the same.
  private state: { align: Align; bold: boolean; width: number; height: number } = {
    align: "left",
    bold: false,
    width: 1,
    height: 1,
  };

  constructor(options: EscPosOptions = {}) {
    this.options = { chinese: "none", dots: 576, columns: 48, ...options };
  }

  /** `ESC @`: reset to defaults. Starts every job. */
  init(): this {
    this.state = { align: "left", bold: false, width: 1, height: 1 };
    return this.raw(ESC, 0x40);
  }

  /**
   * `FS .`: leave Chinese (double-byte) mode. Many printers made for the Chinese
   * market start in it and would garble any byte above 0x7f.
   */
  singleByte(): this {
    return this.raw(0x1c, 0x2e);
  }

  /** `ESC t n`: select a character code page. */
  codePage(page: number): this {
    return this.raw(ESC, 0x74, byte(page));
  }

  /** `ESC a n`. */
  align(align: Align): this {
    this.state.align = align;
    return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[align]);
  }

  /** `ESC E n`. */
  bold(on: boolean): this {
    this.state.bold = on;
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  /** `GS ! n`: character size, 1–8 times wider and taller. */
  size(width: number, height: number): this {
    if (width < 1 || width > 8 || height < 1 || height > 8) throw new RangeError("Size is 1 to 8");
    this.state.width = width;
    this.state.height = height;
    return this.raw(GS, 0x21, ((width - 1) << 4) | (height - 1));
  }

  /** Text without a line feed. Non-ASCII characters are transliterated. */
  text(text: string): this {
    this.out.push(...encodeAscii(text));
    return this;
  }

  /**
   * Text followed by a line feed. A line with Chinese characters prints with
   * the printer's font or as an image, depending on the `chinese` option.
   */
  line(text = ""): this {
    const chinese = [...text].some((char) => isWide(char.codePointAt(0) ?? 0));
    if (!chinese || this.options.chinese === "none") return this.text(text).raw(LF);
    if (this.options.chinese === "native") return this.chineseText(text).raw(LF);
    const { dots, columns } = this.options;
    return this.image(renderLine(text, { dots, cell: Math.floor(dots / columns), ...this.state }));
  }

  /** `FS &` … `FS .`: text in the printer's Chinese mode, GBK for wide characters. */
  private chineseText(text: string): this {
    this.raw(0x1c, 0x26);
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0;
      if (isWide(code))
        this.out.push(...(gbk(code) ?? [0xa3, 0xbf])); // "？"
      else this.text(toAscii(char));
    }
    return this.raw(0x1c, 0x2e);
  }

  /** `ESC d n`: print and feed n lines. */
  feed(lines: number): this {
    return lines > 0 ? this.raw(ESC, 0x64, byte(lines)) : this;
  }

  /** `GS V m`: cut (function A, without feeding; feed first). */
  cut(kind: Cut): this {
    return this.raw(GS, 0x56, kind === "full" ? 0 : 1);
  }

  /** `ESC p m t1 t2`: pulse the cash drawer on pin 2 (50 ms on, 500 ms off). */
  openDrawer(): this {
    return this.raw(ESC, 0x70, 0, 0x19, 0xfa);
  }

  /** `GS ( k`: a QR code (model 2, error correction M) with the printer's own encoder. */
  qr(data: string, moduleSize = 6): this {
    const bytes = encodeAscii(data);
    const length = bytes.length + 3;
    return this.raw(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0) // model 2
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, byte(Math.min(16, Math.max(1, moduleSize)))) // module size
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31) // error correction M
      .raw(GS, 0x28, 0x6b, length & 0xff, (length >> 8) & 0xff, 0x31, 0x50, 0x30, ...bytes) // store
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30); // print
  }

  /**
   * A barcode with the printer's own encoder (ADR 0042): `GS H 0` (no text under it; layouts
   * print their own), `GS w` module width, `GS h` height in dots, then `GS k` in function B:
   * EAN-13 (m 67, the 12 digits before the check), EAN-8 (m 68, 7 digits), Code 128 (m 73,
   * the sets as `code128Symbols` chose them: `{B`/`{C` to start and switch, set C pairs as byte
   * values, `{{` for a brace). The printer adds the check digit or symbol.
   */
  barcode(
    symbology: Symbology,
    data: string,
    options: { moduleDots: number; height: number },
  ): this {
    this.raw(GS, 0x48, 0)
      .raw(GS, 0x77, byte(options.moduleDots))
      .raw(GS, 0x68, byte(options.height));
    if (symbology !== "code128") {
      const digits = encodeAscii(data.slice(0, -1));
      return this.raw(GS, 0x6b, symbology === "ean13" ? 67 : 68, digits.length, ...digits);
    }
    const symbols = code128Symbols(data).slice(0, -2);
    const bytes: number[] = [];
    let set: "B" | "C" = "B";
    for (const value of symbols) {
      if (value === CODE128.startB || value === CODE128.codeB) {
        bytes.push(0x7b, 0x42);
        set = "B";
      } else if (value === CODE128.startC || value === CODE128.codeC) {
        bytes.push(0x7b, 0x43);
        set = "C";
      } else if (set === "C") {
        bytes.push(value);
      } else {
        bytes.push(...(value + 32 === 0x7b ? [0x7b, 0x7b] : [value + 32]));
      }
    }
    return this.raw(GS, 0x6b, 73, byte(bytes.length), ...bytes);
  }

  /**
   * `GS v 0`: a raster image, sent in bands of at most `bandHeight` rows so it
   * fits small printer buffers.
   */
  image(bitmap: Bitmap, bandHeight = 128): this {
    if (bitmap.width % 8 !== 0) throw new RangeError("Image width must be a multiple of 8 dots");
    const rowBytes = bitmap.width / 8;
    for (let top = 0; top < bitmap.height; top += bandHeight) {
      const rows = Math.min(bandHeight, bitmap.height - top);
      this.raw(GS, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, rows & 0xff, rows >> 8);
      this.out.push(...bitmap.data.subarray(top * rowBytes, (top + rows) * rowBytes));
    }
    return this;
  }

  raw(...bytes: number[]): this {
    this.out.push(...bytes);
    return this;
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

function byte(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 255)
    throw new RangeError(`Not a byte: ${value}`);
  return value;
}

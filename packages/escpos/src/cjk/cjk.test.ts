import { expect, it, describe as suite } from "vitest";
import { EscPos } from "../builder";
import { describe } from "../describe";
import { fromGbk, gbk, glyph } from "./font";
import { renderLine } from "./raster";

/** A bitmap as rows of "#" and ".", for eyeballing in a failing test. */
function art(bitmap: { width: number; height: number; data: Uint8Array }, columns: number) {
  const rows: string[] = [];
  for (let y = 0; y < bitmap.height; y++) {
    let row = "";
    for (let x = 0; x < columns; x++) {
      const byte = bitmap.data[y * (bitmap.width / 8) + (x >> 3)] ?? 0;
      row += byte & (0x80 >> (x & 7)) ? "#" : ".";
    }
    rows.push(row.trimEnd());
  }
  return rows.join("\n");
}

const style = { dots: 576, cell: 12, align: "left", bold: false, width: 1, height: 1 } as const;

suite("Chinese font", () => {
  it("has Unifont glyphs for ASCII and GBK", () => {
    expect(glyph(0x41)?.width).toBe(8);
    expect(glyph(0x4e2d)?.width).toBe(16); // 中
    expect(glyph(0x6930)?.width).toBe(16); // 椰
    expect(glyph(0x7cbf)?.width).toBe(16); // 粿, as in 炒粿条: GBK but not GB2312
    expect(glyph(0x9ede)?.width).toBe(16); // 點 (traditional)
    expect(glyph(0x1f600)).toBeUndefined(); // emoji: not in the font
  });

  it("maps characters to GBK bytes and back", () => {
    expect(gbk(0x4e2d)).toEqual([0xd6, 0xd0]); // 中
    expect(gbk(0x8c22)).toEqual([0xd0, 0xbb]); // 谢
    expect(gbk(0xff1f)).toEqual([0xa3, 0xbf]); // ？
    expect(gbk(0x7cbf)).toEqual([0xbc, 0x40]); // 粿
    expect(gbk(0x41)).toBeUndefined();
    expect(fromGbk(0xd6, 0xd0)).toBe("中");
    expect(fromGbk(0xa1, 0x7f)).toBeUndefined();
  });
});

suite("lines drawn as images", () => {
  it("gives a wide character two columns of 12 dots, 24 dots high", () => {
    const bitmap = renderLine("中A", style);
    expect(bitmap).toMatchObject({ width: 576, height: 24 });
    expect(art(bitmap, 36)).toMatchSnapshot();
  });

  it("aligns, enlarges and embolds like printed text", () => {
    const left = renderLine("中", style);
    const right = renderLine("中", { ...style, align: "right" });
    const big = renderLine("中", { ...style, width: 2, height: 2 });
    const bold = renderLine("中", { ...style, bold: true });
    const ink = (bitmap: { data: Uint8Array }) =>
      [...bitmap.data].reduce((sum, byte) => sum + byte.toString(2).replaceAll("0", "").length, 0);
    expect(
      art(right, 576)
        .split("\n")
        .every((row) => row.length === 0 || row.length > 552),
    ).toBe(true);
    expect(big.height).toBe(48);
    expect(ink(big)).toBeGreaterThan(ink(left) * 3);
    expect(ink(bold)).toBeGreaterThan(ink(left));
    const centered = renderLine("中", { ...style, align: "center" });
    const firstInk = art(centered, 576)
      .split("\n")
      .map((row) => row.indexOf("#"))
      .filter((index) => index >= 0);
    expect(Math.min(...firstInk)).toBeGreaterThanOrEqual(276);
  });

  it("stops at the edge of the paper and shows ？ for characters it lacks", () => {
    const long = renderLine("中".repeat(40), { ...style, dots: 384 });
    expect(long.width).toBe(384);
    expect(art(renderLine("𠀀", style), 24)).toBe(art(renderLine("？", style), 24));
  });
});

suite("EscPos with Chinese", () => {
  it("prints Chinese with the printer's font in native mode", () => {
    const bytes = new EscPos({ chinese: "native" }).line("Total 合计 RM1").bytes();
    expect([...bytes.subarray(0, 2)]).toEqual([0x1c, 0x26]);
    expect(describe(bytes)).toBe("[FS &]Total 合计 RM1[FS .]\n");
  });

  it("draws the whole line as an image in image mode", () => {
    const p = new EscPos({ chinese: "image", dots: 384, columns: 32 });
    expect(describe(p.line("Total 合计").line("Total").bytes())).toBe("[IMAGE 384x24]Total\n");
  });

  it("keeps the old behaviour when Chinese is off, and for lines without it", () => {
    expect(describe(new EscPos().line("合计").bytes())).toBe("??\n");
    expect(describe(new EscPos({ chinese: "native" }).line("Café").bytes())).toBe("Cafe\n");
  });
});

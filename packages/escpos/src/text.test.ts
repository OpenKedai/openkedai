import { describe, expect, it } from "vitest";
import { displayWidth, toAscii, twoColumns, wrap } from "./text";

describe("text", () => {
  it("transliterates to ASCII", () => {
    expect(toAscii("Café “Kopi” – 2 × RM5 · ok…")).toBe('Cafe "Kopi" - 2 x RM5 - ok...');
    expect(toAscii("咖啡\tok")).toBe("???ok");
  });

  it("counts wide characters as two columns", () => {
    expect(displayWidth("Kopi")).toBe(4);
    expect(displayWidth("咖啡")).toBe(4);
    expect(displayWidth("한")).toBe(2);
  });

  it("wraps at spaces and breaks long words", () => {
    expect(wrap("Mee Goreng Mamak Special", 10)).toEqual(["Mee Goreng", "Mamak", "Special"]);
    expect(wrap("Supercalifragilistic", 8)).toEqual(["Supercal", "ifragili", "stic"]);
    expect(wrap("a\nb", 10)).toEqual(["a", "b"]);
  });

  it("never starts a Chinese line with closing punctuation", () => {
    // The QR slip's auto-accept wording is 25 characters on a 48-column line: the full stop went
    // onto a line of its own. The character before it goes down with it instead.
    const steps = "在手机上选择并发送，订单直接送到厨房，到柜台付款。";
    expect(wrap(steps, 48)).toEqual(["在手机上选择并发送，订单直接送到厨房，到柜台付", "款。"]);
    expect(wrap("一二三，四五", 6)).toEqual(["一二", "三，四", "五"]);
    expect(wrap("一二三」。四", 6)).toEqual(["一二", "三」。", "四"]);
    // A line of nothing but punctuation can't be helped.
    expect(wrap("。。。。", 4)).toEqual(["。。", "。。"]);
  });

  it("puts the right column on the first line", () => {
    expect(twoColumns("1 x Nasi Lemak", "12.90", 24)).toEqual(["1 x Nasi Lemak     12.90"]);
    expect(twoColumns("1 x Mee Goreng Mamak Special", "10.50", 20)).toEqual([
      "1 x Mee Goreng 10.50",
      "Mamak Special",
    ]);
  });
});

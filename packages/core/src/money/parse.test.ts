import { describe, expect, it } from "vitest";
import { formatRate, parseMoney, parseRate } from "./parse";

describe("parseMoney", () => {
  it.each([
    ["12.90", 1290],
    ["12.9", 1290],
    ["12", 1200],
    [" 0.05 ", 5],
    ["1,234.50", 123450],
    [".5", 50],
    ["-3.20", -320],
  ])("%s → %i sen", (text, expected) => {
    expect(parseMoney(text, 2)).toBe(expected);
  });

  it.each(["", "abc", "12.905", "1.2.3", "RM5", "-", "."])("rejects %j", (text) => {
    expect(parseMoney(text, 2)).toBeNull();
  });

  describe("commas, only as thousands separators", () => {
    it.each([
      ["1,234.50", 123450],
      ["12,345", 1234500],
      ["123,456.7", 12345670],
      ["1,234,567.89", 123456789],
      ["1,234.", 123400],
      ["-1,234.50", -123450],
      [" 1,000 ", 100000],
    ])("reads %j as %i sen", (text, expected) => {
      expect(parseMoney(text, 2)).toBe(expected);
    });

    // "3,45" is a decimal comma: reading it as RM345.00 would charge a hundred times more.
    it.each([
      "3,45",
      "3,4",
      "12,90",
      "1,23,4",
      ",5",
      ",500",
      "1,",
      "1,000,",
      "1,2345",
      "12,34.50",
      "1.234,50",
      "1.23,4",
      "1,234.5,0",
      "1,,234",
      "1, 234",
      // The first group has more than three digits: not grouped from the left.
      "1234,567",
      // A leading zero is never grouped: "0,500" is a decimal comma (half a ringgit).
      "0,500",
      "00,500",
      "-,5",
    ])("refuses %j", (text) => {
      expect(parseMoney(text, 2)).toBeNull();
    });

    it("groups thousands in a currency without minor units too", () => {
      expect(parseMoney("1,500", 0)).toBe(1500);
      expect(parseMoney("1,50", 0)).toBeNull();
    });
  });

  it("handles currencies without minor units", () => {
    expect(parseMoney("1500", 0)).toBe(1500);
    expect(parseMoney("15.5", 0)).toBeNull();
  });

  it("returns null, rather than throwing, for an amount too large to hold exactly", () => {
    expect(parseMoney("90071992547409.91", 2)).toBe(9_007_199_254_740_991);
    expect(parseMoney("90071992547409.92", 2)).toBeNull();
    expect(parseMoney("99999999999999999999", 2)).toBeNull();
    expect(parseMoney("-99999999999999999999", 2)).toBeNull();
  });
});

describe("rates", () => {
  it.each([
    ["10", 1000],
    ["6", 600],
    ["10.5", 1050],
    ["0.25", 25],
    ["100", 10000],
  ])("parses %s%% as %i basis points", (text, expected) => {
    expect(parseRate(text)).toBe(expected);
  });

  it.each(["", "101", "-1", "1.234", "ten"])("rejects %j", (text) => {
    expect(parseRate(text)).toBeNull();
  });

  it.each([
    [1000, "10%"],
    [600, "6%"],
    [1050, "10.5%"],
    [25, "0.25%"],
    [0, "0%"],
  ])("formats %i as %s", (basisPoints, expected) => {
    expect(formatRate(basisPoints)).toBe(expected);
  });
});

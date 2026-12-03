import { describe, expect, it } from "vitest";
import { readXlsx, XLSX_LIMITS } from "./xlsx";
import { makeXlsx, makeZip } from "./xlsx.testkit";
import { readEntry, ZIP_LIMITS, zipEntries } from "./zip";

describe("readXlsx", () => {
  it("reads the first sheet: shared and inline strings, numbers as written, booleans", () => {
    const file = makeXlsx([
      ["Name", "Price", "Barcode", "Taxable", "Added"],
      ["Kopi O", 2.2, 4006381333931, true, 46000],
      [{ inline: "Teh <tarik> & co" }, "3.50", "036000291452", false, ""],
      ["", "", "", "", ""],
      ["矿泉水", 1, "", "", ""],
    ]);
    expect(readXlsx(file, 100)).toEqual({
      header: ["Name", "Price", "Barcode", "Taxable", "Added"],
      records: [
        // A date stays Excel's day number: nothing is guessed.
        { line: 2, cells: ["Kopi O", "2.2", "4006381333931", "TRUE", "46000"] },
        { line: 3, cells: ["Teh <tarik> & co", "3.50", "036000291452", "FALSE"] },
        { line: 5, cells: ["矿泉水", "1"] },
      ],
    });
  });

  it("never runs a formula: the value Excel saved is read, and text stays text", () => {
    const file = makeXlsx([
      ["Name", "Price"],
      ['=HYPERLINK("http://evil")', { f: "1+1", v: "2" }],
      [{ f: 'CONCAT("=cmd","|x")', v: "=cmd|x" }, "1"],
    ]);
    const sheet = readXlsx(file, 100);
    expect(sheet).toMatchObject({
      records: [{ cells: ['=HYPERLINK("http://evil")', "2"] }, { cells: ["=cmd|x", "1"] }],
    });
  });

  it("stops reading after one row too many", () => {
    const rows = [["Name"], ...Array.from({ length: 50 }, (_, i) => [`Item ${i}`])];
    const sheet = readXlsx(makeXlsx(rows), 10);
    expect("records" in sheet && sheet.records.length).toBe(11);
  });

  it("refuses a zip bomb, a sheet past the column limit, and files that aren't workbooks", () => {
    // 50 MB of spaces deflate to about 50 KB; the reader stops at its limit while inflating.
    const bomb = makeZip([
      {
        name: "xl/workbook.xml",
        data: '<workbook><sheets><sheet r:id="rId1"/></sheets></workbook>',
      },
      { name: "xl/worksheets/sheet1.xml", data: " ".repeat(50 * 1024 * 1024) },
    ]);
    expect(bomb.length).toBeLessThan(1024 * 1024);
    expect(readXlsx(bomb, 100)).toEqual({ key: "office.import.error.xlsxSize" });

    const wide = makeXlsx([["Name"], ["x"]]).toString("latin1");
    expect(wide).toContain("sheet1");
    const far = makeZip([
      { name: "xl/workbook.xml", data: "<workbook/>" },
      {
        name: "xl/worksheets/sheet1.xml",
        data: '<worksheet><sheetData><row r="1"><c r="ZZZ1" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>',
      },
    ]);
    expect(readXlsx(far, 100)).toEqual({
      key: "office.import.error.xlsxColumns",
      params: { max: XLSX_LIMITS.columns },
    });
    expect(readXlsx(Buffer.from("PK\u0003\u0004 not really"), 100)).toEqual({
      key: "office.import.error.xlsx",
    });
    expect(readXlsx(makeZip([{ name: "word/document.xml", data: "<w/>" }]), 100)).toEqual({
      key: "office.import.error.xlsx",
    });
  });

  it("refuses more text than a CSV file may hold", () => {
    const long = "x".repeat(30_000);
    const rows = [["Name"], ...Array.from({ length: 70 }, () => [long])];
    expect(readXlsx(makeXlsx(rows), 100)).toEqual({ key: "server.import.tooLarge" });
  });

  it("counts every cell a row spreads over, so a tiny file of far-right cells can't fill memory", () => {
    // Each row's one cell sits in the last column allowed: 10,000 rows of 1,000 cells in a file
    // of about 50 KB. As a CSV that is 10 million separators, five times what the hub reads.
    const cell = (row: number) =>
      `<row r="${row}"><c r="ALL${row}" t="inlineStr"><is><t>x</t></is></c></row>`;
    const rows = Array.from({ length: 10_001 }, (_, index) => cell(index + 1)).join("");
    const wide = makeZip([
      {
        name: "xl/workbook.xml",
        data: '<workbook xmlns:r="r"><sheets><sheet name="a" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: "xl/worksheets/sheet1.xml",
        data: `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
      },
    ]);
    expect(wide.length).toBeLessThan(100_000);
    expect(readXlsx(wide, 10_000)).toEqual({ key: "server.import.tooLarge" });
    // A real sheet with a few empty columns between its cells still reads.
    const gaps = makeXlsx([
      ["Name", "", "", "Price"],
      ["Kopi", "", "", "2.50"],
    ]);
    expect(readXlsx(gaps, 100)).toMatchObject({ header: ["Name", "", "", "Price"] });
  });
});

describe("readXlsx on hostile markup", () => {
  // Elements opened and never closed made the reader's lazy patterns rescan the rest of the
  // text from every opening: a 25 KB upload held the hub's only thread for hours. Each case
  // here is about a megabyte of markup; read in linear time it takes milliseconds, while the
  // old reader needed minutes, so the limit below can't fail on a slow or busy machine.
  const workbook =
    '<workbook xmlns:r="r"><sheets><sheet name="a" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const rels =
    '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';
  const header = '<row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is></c></row>';
  const many = (text: string) => text.repeat(200_000);
  const cases: Record<
    string,
    { workbook?: string; rels?: string; sheet?: string; shared?: string }
  > = {
    "rows never closed": { sheet: `${header}${many("<row>")}` },
    "rows without an end to their tag": { sheet: `${header}${many("<row")}` },
    "cells never closed": { sheet: `${header}<row r="2">${many("<c>")}</row>` },
    "string items never closed": { shared: many("<si>") },
    "text runs never closed": { shared: `<si>${many("<t>")}</si>` },
    "sheets without an end to their tag": { workbook: `<workbook>${many("<sheet")}</workbook>` },
    "relationships without an end": { rels: `<Relationships>${many("<Relationship")}` },
  };
  it("still leaves phonetic guides out of a string's text", () => {
    const zip = makeZip([
      { name: "xl/workbook.xml", data: workbook },
      { name: "xl/_rels/workbook.xml.rels", data: rels },
      {
        name: "xl/worksheets/sheet1.xml",
        data: `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row></sheetData></worksheet>`,
      },
      {
        name: "xl/sharedStrings.xml",
        data: '<sst><si><r><t>Teh</t></r><rPh sb="0" eb="1"><t>TE</t></rPh><r><t xml:space="preserve"> tarik</t></r></si><si><t>Harga</t><rPh/></si></sst>',
      },
    ]);
    expect(readXlsx(zip, 10)).toMatchObject({ header: ["Teh tarik", "Harga"] });
  });
  for (const [name, parts] of Object.entries(cases)) {
    it(`reads ${name} in linear time`, () => {
      const zip = makeZip([
        { name: "xl/workbook.xml", data: parts.workbook ?? workbook },
        { name: "xl/_rels/workbook.xml.rels", data: parts.rels ?? rels },
        {
          name: "xl/worksheets/sheet1.xml",
          data: `<worksheet><sheetData>${parts.sheet ?? header}</sheetData></worksheet>`,
        },
        ...(parts.shared === undefined
          ? []
          : [{ name: "xl/sharedStrings.xml", data: `<sst>${parts.shared}</sst>` }]),
      ]);
      expect(zip.length).toBeLessThan(50_000);
      const started = performance.now();
      readXlsx(zip, 10_000);
      expect(performance.now() - started).toBeLessThan(3_000);
    });
  }
});

describe("zip", () => {
  it("reads stored and deflated entries, and refuses encrypted or zip64 ones", () => {
    const zip = makeZip([
      { name: "a.txt", data: "hello", store: true },
      { name: "b.txt", data: "world ".repeat(100) },
    ]);
    const entries = zipEntries(zip);
    expect([...entries.keys()]).toEqual(["a.txt", "b.txt"]);
    const text = (name: string) =>
      new TextDecoder().decode(readEntry(zip, entries.get(name) as never));
    expect(text("a.txt")).toBe("hello");
    expect(text("b.txt")).toBe("world ".repeat(100));
    expect(() => readEntry(zip, entries.get("b.txt") as never, 10)).toThrow("too large");

    const encrypted = Buffer.from(zip);
    const central = encrypted.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    encrypted.writeUInt16LE(1, central + 8);
    expect(() => zipEntries(encrypted)).toThrow("encrypted");

    const many = Buffer.from(zip);
    many.writeUInt16LE(0xffff, many.length - 22 + 10);
    expect(() => zipEntries(many)).toThrow("zip64");
    expect(ZIP_LIMITS.entries).toBeLessThan(0xffff);
    expect(() => zipEntries(Buffer.from("no zip here"))).toThrow();
  });
});

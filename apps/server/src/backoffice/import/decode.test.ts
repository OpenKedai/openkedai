import { describe, expect, it } from "vitest";
import { decodeText } from "./decode";
import { readTable } from "./table";

const utf16 = (text: string, bigEndian = false, mark = true) => {
  const body = Buffer.from(text, "utf16le");
  if (bigEndian) body.swap16();
  const bom = mark ? (bigEndian ? [0xfe, 0xff] : [0xff, 0xfe]) : [];
  return Buffer.concat([Buffer.from(bom), body]);
};

describe("decodeText", () => {
  it("reads UTF-8 with or without its mark, and UTF-16 with or without one", () => {
    expect(decodeText(Buffer.from("﻿name\nKopi"))).toEqual({
      text: "name\nKopi",
      encoding: "utf-8",
    });
    expect(decodeText(Buffer.from("nama\n咖啡"))).toEqual({
      text: "nama\n咖啡",
      encoding: "utf-8",
    });
    expect(decodeText(utf16("name\tprice\nTeh\t2.00"))).toEqual({
      text: "name\tprice\nTeh\t2.00",
      encoding: "utf-16le",
    });
    expect(decodeText(utf16("name\tprice", true))).toMatchObject({ encoding: "utf-16be" });
    expect(decodeText(utf16("name\tprice\nTeh\t2.00", false, false))).toMatchObject({
      text: "name\tprice\nTeh\t2.00",
      encoding: "utf-16le",
    });
  });

  it("reads older exports as GBK when they hold Chinese, else as Windows-1252", () => {
    const gbk = Buffer.from([0x6e, 0x61, 0x6d, 0x65, 0x0a, 0xbf, 0xa7, 0xb7, 0xc8]); // name\n咖啡
    expect(decodeText(gbk)).toEqual({ text: "name\n咖啡", encoding: "gb18030" });
    const western = Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x2c, 0x31]); // Café,1
    expect(decodeText(western)).toEqual({ text: "Café,1", encoding: "windows-1252" });
  });

  it("uses the encoding the owner chose, and says when the bytes don't fit it", () => {
    const big5 = Buffer.from([0xa9, 0x40, 0xb0, 0xd8]); // 咖啡 in Big5
    expect(decodeText(big5, "big5")).toEqual({ text: "咖啡", encoding: "big5" });
    expect(decodeText(Buffer.from([0xff, 0x41]), "utf-8")).toEqual({ error: "encoding" });
  });
});

describe("readTable", () => {
  it("reads tab-separated Unicode text from Excel, and refuses .xls and binary files", () => {
    const read = readTable(utf16("Name\tPrice\r\nKopi O\t2,20\r\n"));
    expect(read).toMatchObject({
      kind: "csv",
      encoding: "utf-16le",
      separator: "\t",
      table: { header: ["Name", "Price"], records: [{ line: 2, cells: ["Kopi O", "2,20"] }] },
    });
    expect(readTable(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).toEqual({
      key: "office.import.error.xls",
    });
    expect(readTable(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 1, 2]))).toEqual({
      key: "office.import.error.binary",
    });
    expect(readTable(Buffer.from("name\nKop�\n"))).toEqual({
      key: "office.import.error.encoding",
    });
  });
});

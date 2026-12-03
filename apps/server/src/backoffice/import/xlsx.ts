import type { CsvRecord, FileError } from "../product-csv-parse";
import { readEntry, ZipError, zipEntries } from "./zip";

/**
 * The first sheet of an Excel workbook (.xlsx), as rows of text: shared strings, inline strings,
 * numbers and booleans exactly as the file stores them (a barcode stays 4006381333932, never
 * 4.00638E+12; a date stays Excel's day number). Formulas are never run: a formula cell gives
 * the value Excel saved with it. No dependency: the zip is read with `node:zlib` (`zip.ts`).
 */

export const XLSX_LIMITS = {
  /**
   * Text in all cells together, in characters, each cell (empty ones within a row too) counting
   * one more for its separator: the same as a CSV file's.
   */
  characters: 2_000_000,
  /** Columns: a product list has a few dozen; Excel allows 16,384. */
  columns: 1_000,
} as const;

export type Sheet = { header: string[]; records: CsvRecord[] };

/** Rows past `maxRows` data rows are not read: the caller refuses the file for having too many. */
export function readXlsx(bytes: Uint8Array, maxRows: number): Sheet | FileError {
  try {
    return readSheet(bytes, maxRows);
  } catch (error) {
    if (error instanceof SheetError) return { key: error.key, params: error.params };
    if (error instanceof ZipError && error.message === "too large") {
      return { key: "office.import.error.xlsxSize" };
    }
    return { key: "office.import.error.xlsx" };
  }
}

class SheetError extends Error {
  readonly key: string;
  readonly params?: Record<string, string | number>;
  constructor(key: string, params?: Record<string, string | number>) {
    super(key);
    this.key = key;
    if (params) this.params = params;
  }
}

/** An element name with any namespace prefix (`x:row` as well as `row`). */
const tag = (name: string) => `(?:[A-Za-z_][\\w.-]*:)?${name}`;

/**
 * Each `name` element of `xml`, as its attributes and body (empty when self-closing), in one
 * pass. A lazy `<x>([\s\S]*?)</x>` pattern rescans the rest of the text from every opening
 * that is never closed (a hostile file of unclosed tags held the hub's thread for hours), so
 * the closing tag is looked for once from each opening, and an unclosed one ends the walk.
 * Attributes never hold `<` (XML forbids it), so an opening's tag stops at the next `<`.
 */
function* elements(xml: string, name: string): Generator<[attributes: string, body: string]> {
  const open = new RegExp(`<${tag(name)}(?=[\\s/>])([^<>]*?)(/?)>`, "g");
  const close = new RegExp(`</${tag(name)}\\s*>`, "g");
  for (let match = open.exec(xml); match; match = open.exec(xml)) {
    if (match[2] === "/") {
      yield [match[1] ?? "", ""];
      continue;
    }
    close.lastIndex = open.lastIndex;
    const end = close.exec(xml);
    if (!end) return;
    yield [match[1] ?? "", xml.slice(open.lastIndex, end.index)];
    open.lastIndex = close.lastIndex;
  }
}

function readSheet(bytes: Uint8Array, maxRows: number): Sheet {
  const entries = zipEntries(bytes);
  const text = (name: string) => {
    const entry = entries.get(name);
    return entry ? new TextDecoder().decode(readEntry(bytes, entry)) : undefined;
  };
  const workbook = text("xl/workbook.xml");
  if (workbook === undefined) throw new SheetError("office.import.error.xlsx");
  const sheetPath = firstSheetPath(workbook, text("xl/_rels/workbook.xml.rels") ?? "");
  const sheet = text(sheetPath);
  if (sheet === undefined) throw new SheetError("office.import.error.xlsx");

  const shared: string[] = [];
  let characters = 0;
  const charge = (amount: number) => {
    characters += amount;
    if (characters > XLSX_LIMITS.characters) throw new SheetError("server.import.tooLarge");
  };
  const count = (value: string) => {
    charge(value.length);
    return value;
  };
  const sharedXml = text("xl/sharedStrings.xml") ?? "";
  for (const [, body] of elements(sharedXml, "si")) shared.push(runs(body));

  const rows: { line: number; cells: string[] }[] = [];
  const valuePattern = new RegExp(`<${tag("v")}>([^<]*)</${tag("v")}>`);
  let line = 0;
  for (const [rowAttributes, rowBody] of elements(sheet, "row")) {
    const number = Number(attribute(rowAttributes, "r"));
    line = Number.isSafeInteger(number) && number > line ? number : line + 1;
    const cells: string[] = [];
    let column = -1;
    for (const [attributes, body] of elements(rowBody, "c")) {
      const ref = attribute(attributes, "r");
      column = ref ? columnIndex(ref) : column + 1;
      if (column >= XLSX_LIMITS.columns) {
        throw new SheetError("office.import.error.xlsxColumns", { max: XLSX_LIMITS.columns });
      }
      const type = attribute(attributes, "t");
      const raw = unescapeXml(valuePattern.exec(body)?.[1] ?? "");
      let value: string;
      if (type === "s") value = shared[Number(raw)] ?? "";
      else if (type === "inlineStr") value = runs(body);
      else if (type === "b") value = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : raw;
      else if (type === "e") value = "";
      else value = raw;
      // Every cell counts one character besides its text, as a CSV's separator does, empty
      // ones a row skips over included: a few bytes of far-right cells would otherwise make
      // millions of empty cells.
      charge(Math.max(0, column - cells.length) + 1);
      while (cells.length < column) cells.push("");
      cells[column] = count(value);
    }
    if (cells.some((value) => value.trim() !== "")) rows.push({ line, cells });
    // The header and one row too many are enough to refuse the file.
    if (rows.length > maxRows + 1) break;
  }
  const [header, ...records] = rows;
  if (!header) throw new SheetError("office.import.error.header");
  return { header: header.cells.map((name) => name.trim()), records };
}

/** The path of the workbook's first sheet, through its relationship. */
function firstSheetPath(workbook: string, rels: string): string {
  const sheet = new RegExp(`<${tag("sheet")}(?=[\\s/>])([^<>]*?)/?>`).exec(workbook);
  const id = sheet ? attribute(sheet[1] ?? "", "r:id") : undefined;
  for (const match of rels.matchAll(/<(?:\w+:)?Relationship(?=[\s/>])([^<>]*?)\/?>/g)) {
    if (attribute(match[1] ?? "", "Id") !== id) continue;
    const target = attribute(match[1] ?? "", "Target") ?? "";
    return target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  }
  return "xl/worksheets/sheet1.xml";
}

/** The text of a string item: its `<t>` runs joined, phonetic guides left out. */
function runs(xml: string): string {
  let text = "";
  // Phonetic guides (`rPh`) hold `t` runs of their own: they are cut out first.
  const close = new RegExp(`</${tag("rPh")}\\s*>`, "g");
  const open = new RegExp(`<${tag("rPh")}(?=[\\s/>])[^<>]*?(/?)>`, "g");
  let rest = "";
  let from = 0;
  for (let match = open.exec(xml); match; match = open.exec(xml)) {
    rest += xml.slice(from, match.index);
    if (match[1] === "/") {
      from = open.lastIndex;
      continue;
    }
    close.lastIndex = open.lastIndex;
    const end = close.exec(xml);
    from = end ? close.lastIndex : xml.length;
    if (!end) break;
    open.lastIndex = close.lastIndex;
  }
  rest += xml.slice(from);
  for (const [, body] of elements(rest, "t")) text += unescapeXml(body);
  return text;
}

function attribute(attributes: string, name: string): string | undefined {
  const escaped = name.replace(/[.:]/g, "\\$&");
  const match = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return match ? unescapeXml(match[1] ?? match[2] ?? "") : undefined;
}

/** "B7" → 1; "AA3" → 26. */
function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "";
  if (letters === "" || letters.length > 3) return XLSX_LIMITS.columns;
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function unescapeXml(text: string): string {
  if (!text.includes("&") && !text.includes("_x")) return text;
  return (
    text
      .replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (whole, name: string) => {
        if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
        const code =
          name[1] === "x" || name[1] === "X"
            ? Number.parseInt(name.slice(2), 16)
            : Number(name.slice(1));
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      })
      // Excel writes control characters as _x000D_ and so on.
      .replace(/_x([0-9A-F]{4})_/g, (_, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      )
  );
}

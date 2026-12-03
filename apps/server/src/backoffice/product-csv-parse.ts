/**
 * Reading a CSV file (RFC 4180) for the product import (ADR 0038). Pure: no I/O, no catalog.
 * The rules for what the cells mean are in `product-csv.ts`.
 */

/** A file-level problem: the whole file is refused, with a back office message key. */
export type FileError = { key: string; params?: Record<string, string | number> };

/** One record of the file, with the line it starts on (the header is line 1). */
export type CsvRecord = { line: number; cells: string[] };

export type Separator = "," | ";" | "\t";
export type ParsedCsv = { separator: Separator; header: string[]; records: CsvRecord[] };

/**
 * Splits a CSV text into records. A byte order mark is dropped; lines end in CRLF or LF; cells
 * are separated by `,`, or by `;` when the header line has more `;` than `,` (as Excel writes it
 * where the decimal mark is a comma), or by tabs when it has more tabs than either (Excel's
 * "Unicode text" and "Text (tab delimited)"). Quoted cells may hold separators, quotes (`""`) and line
 * breaks. Records with only empty cells are skipped.
 */
export function parseCsv(text: string): ParsedCsv | FileError {
  const source = text.startsWith("﻿") ? text.slice(1) : text;
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const tabs = count(firstLine, "\t");
  const semicolons = count(firstLine, ";");
  const commas = count(firstLine, ",");
  const separator: Separator =
    tabs > semicolons && tabs > commas ? "\t" : semicolons > commas ? ";" : ",";

  const records: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  let index = 0;
  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
  const endRecord = () => {
    endCell();
    if (cells.some((value) => value.trim() !== "")) records.push({ line: recordLine, cells });
    cells = [];
  };
  while (index < source.length) {
    const char = source[index] as string;
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 2;
          continue;
        }
        quoted = false;
      } else {
        if (char === "\n") line += 1;
        cell += char;
      }
      index += 1;
      continue;
    }
    if (char === '"' && cell === "") quoted = true;
    else if (char === separator) endCell();
    else if (char === "\r" && source[index + 1] === "\n") {
      index += 1;
      continue;
    } else if (char === "\n") {
      endRecord();
      line += 1;
      recordLine = line;
    } else cell += char;
    index += 1;
  }
  if (quoted) return { key: "office.import.error.quote", params: { line: recordLine } };
  endRecord();
  const [header, ...rest] = records;
  if (!header) return { key: "office.import.error.header" };
  return { separator, header: header.cells.map((name) => name.trim()), records: rest };
}

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

/**
 * The text of a cell as a person meant it: trimmed, and without the apostrophe our own export
 * (`csv()` in `csv.ts`) puts before text starting with `=`, `+`, `-` or `@`, so a spreadsheet
 * never runs it as a formula.
 */
export function cellText(raw: string | undefined): string {
  const text = (raw ?? "").trim();
  return /^'[=+\-@]/.test(text) ? text.slice(1) : text;
}

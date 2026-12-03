import { IMPORT_LIMITS } from "../product-csv";
import { type FileError, parseCsv, type Separator } from "../product-csv-parse";
import { decodeText, type Encoding } from "./decode";
import type { Table } from "./presets/preset";
import { readXlsx } from "./xlsx";

/** What the hub takes as text, in characters (the same as `MAX_CSV_CHARACTERS`). */
export const MAX_TEXT_CHARACTERS = 2_000_000;

export type ReadTable = {
  table: Table;
  kind: "csv" | "xlsx";
  /** For text files: the encoding read and the separator found. */
  encoding?: Encoding;
  separator?: Separator;
};

const ZIP = [0x50, 0x4b, 0x03, 0x04];
/** The old binary Excel format (.xls), which isn't read. */
const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const startsWith = (bytes: Uint8Array, magic: number[]) =>
  magic.every((byte, index) => bytes[index] === byte);

/** A file's first sheet or text as a header and rows, whatever it is. */
export function readTable(bytes: Uint8Array, encoding?: Encoding): ReadTable | FileError {
  if (startsWith(bytes, ZIP)) {
    const sheet = readXlsx(bytes, IMPORT_LIMITS.rows);
    return "key" in sheet ? sheet : { table: sheet, kind: "xlsx" };
  }
  if (startsWith(bytes, OLE)) return { key: "office.import.error.xls" };
  const decoded = decodeText(bytes, encoding);
  if ("error" in decoded) return { key: "office.import.error.encoding" };
  // A replacement character means the text was misdecoded before (or the encoding is wrong).
  if (decoded.text.includes("\uFFFD")) return { key: "office.import.error.encoding" };
  if (decoded.text.includes("\u0000")) return { key: "office.import.error.binary" };
  if (decoded.text.length > MAX_TEXT_CHARACTERS) return { key: "server.import.tooLarge" };
  const parsed = parseCsv(decoded.text);
  if ("key" in parsed) return parsed;
  return {
    table: { header: parsed.header, records: parsed.records },
    kind: "csv",
    encoding: decoded.encoding,
    separator: parsed.separator,
  };
}

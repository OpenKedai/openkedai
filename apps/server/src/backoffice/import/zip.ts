import { inflateRawSync } from "node:zlib";

/**
 * Just enough of the zip format to read an Excel workbook (an .xlsx file is a zip): the central
 * directory, stored and deflated entries. Hard limits keep a hostile file from using the hub's
 * memory: the number of entries, each entry's size once inflated (checked while inflating, not
 * trusted from the header), and no zip64, encryption or other methods.
 */

export const ZIP_LIMITS = {
  /** Entries in the directory: a workbook has a dozen or so. */
  entries: 2_000,
  /** One inflated entry, in bytes (the first sheet of 10,000 rows is well under it). */
  entryBytes: 24 * 1024 * 1024,
} as const;

export type ZipEntry = {
  name: string;
  method: number;
  offset: number;
  compressed: number;
  size: number;
};
export class ZipError extends Error {}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The entries of a zip file, by name. Throws `ZipError` on anything it can't read safely. */
export function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is in the last 22 bytes, plus a comment of up to 65,535 bytes.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65_535); at -= 1) {
    if (view.getUint32(at, true) === EOCD) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new ZipError("no end of central directory");
  const count = view.getUint16(end + 10, true);
  const start = view.getUint32(end + 16, true);
  if (count === 0xffff || start === 0xffffffff) throw new ZipError("zip64");
  if (count > ZIP_LIMITS.entries) throw new ZipError("too many entries");
  const entries = new Map<string, ZipEntry>();
  let at = start;
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) {
      throw new ZipError("bad central directory");
    }
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    if (flags & 1) throw new ZipError("encrypted");
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, { name, method, offset, compressed, size });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** One entry's bytes, inflated, refused past `limit` bytes whatever its header says. */
export function readEntry(
  bytes: Uint8Array,
  entry: ZipEntry,
  limit: number = ZIP_LIMITS.entryBytes,
): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = entry.offset;
  if (at + 30 > bytes.length || view.getUint32(at, true) !== LOCAL) {
    throw new ZipError("bad local header");
  }
  const data = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  if (data + entry.compressed > bytes.length) throw new ZipError("truncated");
  const compressed = bytes.subarray(data, data + entry.compressed);
  if (entry.method === 0) {
    if (entry.compressed > limit) throw new ZipError("too large");
    return compressed;
  }
  if (entry.method !== 8) throw new ZipError("method");
  try {
    return inflateRawSync(compressed, { maxOutputLength: limit });
  } catch (error) {
    throw new ZipError(error instanceof RangeError ? "too large" : "inflate");
  }
}

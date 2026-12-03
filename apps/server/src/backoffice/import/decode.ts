/**
 * The text of a CSV or tab-separated file, whatever the program that saved it used: UTF-8 with or
 * without a byte order mark, UTF-16 (Excel's "Unicode text"), and for older exports GBK
 * (Simplified Chinese Windows), Big5 (Traditional) or Windows-1252 (Western). Node's
 * `TextDecoder` knows them all, so nothing is added to the hub.
 */

export const ENCODINGS = [
  "utf-8",
  "utf-16le",
  "utf-16be",
  "gb18030",
  "big5",
  "windows-1252",
] as const;
export type Encoding = (typeof ENCODINGS)[number];

export type Decoded = { text: string; encoding: Encoding } | { error: "encoding" };

/**
 * Decodes `bytes`, as `encoding` when the owner chose one, else as detected: a byte order mark
 * decides; bytes that are valid UTF-8 are UTF-8; UTF-16 without a mark is told by its zero
 * bytes; then GBK when the text holds Chinese, else Windows-1252. Big5 is only used when chosen:
 * Big5 bytes are valid GBK too, so it can't be told apart without guessing.
 */
export function decodeText(bytes: Uint8Array, encoding?: Encoding): Decoded {
  const strict = (name: Encoding, from = 0) => {
    try {
      return new TextDecoder(name, { fatal: true, ignoreBOM: true }).decode(bytes.subarray(from));
    } catch {
      return undefined;
    }
  };
  const bom = byteOrderMark(bytes);
  if (encoding) {
    const text = strict(encoding, bom?.encoding === encoding ? bom.length : 0);
    return text === undefined ? { error: "encoding" } : { text, encoding };
  }
  if (bom) {
    const text = strict(bom.encoding, bom.length);
    return text === undefined ? { error: "encoding" } : { text, encoding: bom.encoding };
  }
  // Zero bytes are valid UTF-8 too, so UTF-16 without a mark is looked for first.
  const utf16 = utf16WithoutMark(bytes);
  if (utf16) {
    const text = strict(utf16);
    if (text !== undefined) return { text, encoding: utf16 };
  }
  const utf8 = strict("utf-8");
  if (utf8 !== undefined) return { text: utf8, encoding: "utf-8" };
  const gbk = strict("gb18030");
  if (gbk !== undefined && /[一-鿿]/.test(gbk)) return { text: gbk, encoding: "gb18030" };
  const western = strict("windows-1252");
  return western === undefined
    ? { error: "encoding" }
    : { text: western, encoding: "windows-1252" };
}

function byteOrderMark(bytes: Uint8Array): { encoding: Encoding; length: number } | undefined {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: "utf-8", length: 3 };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { encoding: "utf-16le", length: 2 };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { encoding: "utf-16be", length: 2 };
  return undefined;
}

/** Mostly-ASCII text in UTF-16 has a zero in every other byte. */
function utf16WithoutMark(bytes: Uint8Array): Encoding | undefined {
  const sample = Math.min(bytes.length - (bytes.length % 2), 4096);
  if (sample < 4) return undefined;
  let even = 0;
  let odd = 0;
  for (let index = 0; index < sample; index += 2) {
    if (bytes[index] === 0) even += 1;
    if (bytes[index + 1] === 0) odd += 1;
  }
  const pairs = sample / 2;
  if (odd > pairs * 0.4 && even < pairs * 0.05) return "utf-16le";
  if (even > pairs * 0.4 && odd < pairs * 0.05) return "utf-16be";
  return undefined;
}

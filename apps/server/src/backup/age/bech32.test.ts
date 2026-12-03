import { describe, expect, it } from "vitest";
import { bech32Decode, bech32Encode } from "./bech32";

// BIP 173's test vectors.
const VALID = [
  "A12UEL5L",
  "a12uel5l",
  "an83characterlonghumanreadablepartthatcontainsthenumber1andtheexcludedcharactersbio1tt5tgs",
  "abcdef1qpzry9x8gf2tvdw0s3jn54khce6mua7lmqqqxw",
  "11qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqc8247j",
  "split1checkupstagehandshakeupstreamerranterredcaperred2y9e3w",
  "?1ezyfcl",
];
const INVALID = [
  " 1nwldj5", // prefix character out of range
  "\x7f1axkwrx", // prefix character out of range
  "pzry9x0s0muk", // no separator
  "1pzry9x0s0muk", // empty prefix
  "x1b4n0q5v", // invalid data character
  "li1dgmt3", // checksum too short
  "de1lg7wt\xff", // invalid character in checksum
  "A1G7SGD8", // checksum made with the upper-case prefix
  "10a06t8", // empty prefix
  "1qzzfhee", // empty prefix
  "A12uEL5L", // mixed case
  "a12uel5m", // wrong checksum
];

describe("bech32", () => {
  it("decodes BIP 173's valid strings and encodes them back", () => {
    for (const text of VALID) {
      const { prefix, data } = bech32Decode(text);
      expect(bech32Encode(prefix, data)).toBe(text.toLowerCase());
    }
  });

  it("refuses BIP 173's invalid strings", () => {
    for (const text of INVALID) expect(() => bech32Decode(text), text).toThrow(/bech32/);
  });

  it("refuses leftover bits that aren't zero", () => {
    // One 5-bit word holds no whole byte: its bits must be zero padding.
    const valid = bech32Encode("age", Buffer.alloc(0));
    expect(bech32Decode(valid).data).toEqual(Buffer.alloc(0));
    expect(() => bech32Decode(withChecksum("age", [1]))).toThrow(/padding/);
  });

  it("round-trips a 32-byte key, with no length limit", () => {
    const key = Buffer.from(Array.from({ length: 32 }, (_, i) => i * 7));
    const text = bech32Encode("AGE-SECRET-KEY-", key);
    expect(text).toMatch(/^age-secret-key-1[a-z0-9]{58}$/);
    expect(bech32Decode(text.toUpperCase())).toEqual({ prefix: "age-secret-key-", data: key });
    const long = bech32Encode("age1pq", Buffer.alloc(1200, 9));
    expect(bech32Decode(long).data).toEqual(Buffer.alloc(1200, 9));
  });
});

/** A Bech32 string of raw 5-bit words, to make malformed data with a valid checksum. */
function withChecksum(prefix: string, words: number[]): string {
  const charset = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  const codes = [...prefix].map((c) => c.charCodeAt(0));
  const values = [...codes.map((c) => c >>> 5), 0, ...codes.map((c) => c & 31), ...words];
  let check = 1;
  for (const value of [...values, 0, 0, 0, 0, 0, 0]) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) check ^= generator[i] as number;
  }
  check ^= 1;
  const sum = Array.from({ length: 6 }, (_, i) => (check >>> (5 * (5 - i))) & 31);
  return `${prefix}1${[...words, ...sum].map((w) => charset[w]).join("")}`;
}

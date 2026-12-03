/**
 * Bech32 (BIP 173), as age writes its keys: `age1…` recipients and `AGE-SECRET-KEY-1…`
 * identities. Like age, it has no 90-character limit, and a string must be all lower or all
 * upper case.
 */

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values: number[]): number {
  let check = 1;
  for (const value of values) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) check ^= GENERATOR[i] as number;
  }
  return check;
}

function expandPrefix(prefix: string): number[] {
  const codes = [...prefix].map((c) => c.charCodeAt(0));
  return [...codes.map((c) => c >>> 5), 0, ...codes.map((c) => c & 31)];
}

/** Regroups bits, e.g. bytes into 5-bit words; `pad` false refuses leftover non-zero bits. */
function convertBits(data: Iterable<number>, from: number, to: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const max = (1 << to) - 1;
  for (const value of data) {
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >>> bits) & max);
    }
    acc &= (1 << bits) - 1;
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & max);
  } else if (bits >= from || acc !== 0) {
    throw new Error("bech32: invalid padding");
  }
  return out;
}

/** Encodes bytes under a human-readable prefix, in lower case. */
export function bech32Encode(prefix: string, data: Uint8Array): string {
  const hrp = prefix.toLowerCase();
  const words = convertBits(data, 8, 5, true);
  const check = polymod([...expandPrefix(hrp), ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const sum = Array.from({ length: 6 }, (_, i) => (check >>> (5 * (5 - i))) & 31);
  return `${hrp}1${[...words, ...sum].map((w) => CHARSET[w]).join("")}`;
}

/** Decodes a Bech32 string into its prefix (lower case) and bytes. Throws when it isn't valid. */
export function bech32Decode(text: string): { prefix: string; data: Buffer } {
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) {
    throw new Error("bech32: mixed case");
  }
  const lower = text.toLowerCase();
  const at = lower.lastIndexOf("1");
  if (at < 1 || at + 7 > lower.length) throw new Error("bech32: separator misplaced");
  const prefix = lower.slice(0, at);
  for (const c of prefix) {
    const code = c.charCodeAt(0);
    if (code < 33 || code > 126) throw new Error("bech32: invalid prefix character");
  }
  const words: number[] = [];
  for (const c of lower.slice(at + 1)) {
    const word = CHARSET.indexOf(c);
    if (word < 0) throw new Error("bech32: invalid character");
    words.push(word);
  }
  if (polymod([...expandPrefix(prefix), ...words]) !== 1) throw new Error("bech32: bad checksum");
  return { prefix, data: Buffer.from(convertBits(words.slice(0, -6), 5, 8, false)) };
}

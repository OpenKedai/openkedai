import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  generateKeyPairSync,
  hkdfSync,
  timingSafeEqual,
} from "node:crypto";
import { type Identity, parseRecipient, x25519 } from "./keys";

/**
 * The header of an age v1 file (https://github.com/C2SP/C2SP/blob/main/age.md): the version
 * line, one stanza per recipient wrapping the file key, and an HMAC of it all under the file key.
 * Parsing is as strict as the reference implementation, checked against the CCTV test vectors.
 */

export const VERSION_LINE = "age-encryption.org/v1";
export const FILE_KEY_BYTES = 16;
const X25519_INFO = "age-encryption.org/v1/X25519";
/** A header that hasn't ended by now is not an age header. */
const MAX_HEADER_BYTES = 1 << 20;

export type AgeErrorKind = "header" | "no match" | "hmac" | "payload";

/** Why a file can't be decrypted, in the CCTV vectors' categories. */
export class AgeError extends Error {
  readonly kind: AgeErrorKind;

  constructor(kind: AgeErrorKind, message: string) {
    super(message);
    this.name = "AgeError";
    this.kind = kind;
  }
}

export type Stanza = { args: string[]; body: Buffer };

export const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: string, bytes = 32): Buffer =>
  Buffer.from(hkdfSync("sha256", ikm, salt, info, bytes));

const ZERO_NONCE = Buffer.alloc(12);

export function seal(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array): Buffer {
  const cipher = createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
  return Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

/** ChaCha20-Poly1305 decryption; throws when the tag doesn't match. */
export function open(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array): Buffer {
  const decipher = createDecipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
  decipher.setAuthTag(sealed.subarray(sealed.length - 16));
  return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
}

const base64 = (data: Uint8Array): string =>
  Buffer.from(data).toString("base64").replace(/=+$/, "");

/** Unpadded standard base64, refusing anything but the one canonical encoding. */
function fromBase64(text: string): Buffer {
  if (!/^[A-Za-z0-9+/]*$/.test(text) || text.length % 4 === 1) {
    throw new AgeError("header", "invalid base64 in the header");
  }
  const data = Buffer.from(text, "base64");
  if (base64(data) !== text) throw new AgeError("header", "non-canonical base64 in the header");
  return data;
}

/** The X25519 recipient stanza wrapping `fileKey` to `recipient` (an `age1…` string). */
export function x25519Stanza(fileKey: Uint8Array, recipient: string): Stanza {
  const theirs = parseRecipient(recipient);
  const { privateKey, publicKey } = generateKeyPairSync("x25519");
  const share = publicKey.export({ format: "der", type: "spki" }).subarray(12);
  const shared = x25519(privateKey, theirs);
  const wrapKey = hkdf(shared, Buffer.concat([share, theirs]), X25519_INFO);
  return { args: ["X25519", base64(share)], body: seal(wrapKey, ZERO_NONCE, fileKey) };
}

const macKey = (fileKey: Uint8Array) => hkdf(fileKey, Buffer.alloc(0), "header");
const mac = (fileKey: Uint8Array, header: Buffer) =>
  createHmac("sha256", macKey(fileKey)).update(header).digest();

/** The whole header, ending with its MAC line. */
export function encodeHeader(stanzas: Stanza[], fileKey: Uint8Array): Buffer {
  let text = `${VERSION_LINE}\n`;
  for (const stanza of stanzas) {
    text += `-> ${stanza.args.join(" ")}\n`;
    const body = base64(stanza.body);
    // 64 columns a line; the last line is always shorter, even if that means empty.
    for (let at = 0; ; at += 64) {
      text += `${body.slice(at, at + 64)}\n`;
      if (body.length - at < 64) break;
    }
  }
  const header = Buffer.from(`${text}---`, "latin1");
  return Buffer.concat([header, Buffer.from(` ${base64(mac(fileKey, header))}\n`, "latin1")]);
}

export type ParsedHeader = {
  stanzas: Stanza[];
  /** The header up to and including `---`: what the MAC covers. */
  macInput: Buffer;
  mac: Buffer;
  /** Bytes the header takes, up to the payload's nonce. */
  length: number;
};

const isArgument = (arg: string) => /^[\x21-\x7e]+$/.test(arg);

/**
 * Parses a header from the start of `data`. Gives `undefined` when the header hasn't all
 * arrived yet (and `ended` is false); throws an `AgeError` when it isn't valid.
 */
export function parseHeader(data: Buffer, ended: boolean): ParsedHeader | undefined {
  const lines: { text: string; start: number }[] = [];
  let pos = 0;
  for (;;) {
    const end = data.indexOf(0x0a, pos);
    if (end < 0) {
      if (ended) throw new AgeError("header", "the header ends too soon");
      if (data.length > MAX_HEADER_BYTES) throw new AgeError("header", "the header is too long");
      return undefined;
    }
    const text = data.toString("latin1", pos, end);
    lines.push({ text, start: pos });
    pos = end + 1;
    if (lines.length === 1 && text !== VERSION_LINE) {
      throw new AgeError(
        "header",
        text.startsWith("age-encryption.org/") ? "unsupported age version" : "not an age file",
      );
    }
    if (text.startsWith("---")) break;
  }

  const stanzas: Stanza[] = [];
  let index = 1;
  for (;;) {
    const line = lines[index++] as { text: string; start: number };
    if (line.text.startsWith("---")) {
      if (!line.text.startsWith("--- ")) throw new AgeError("header", "malformed MAC line");
      const tag = fromBase64(line.text.slice(4));
      if (tag.length !== 32) throw new AgeError("header", "malformed MAC");
      return { stanzas, macInput: data.subarray(0, line.start + 3), mac: tag, length: pos };
    }
    if (!line.text.startsWith("-> ")) throw new AgeError("header", "malformed stanza");
    const args = line.text.slice(3).split(" ");
    if (!args.every(isArgument)) throw new AgeError("header", "malformed stanza arguments");
    const body: Buffer[] = [];
    for (;;) {
      const bodyLine = lines[index++] as { text: string };
      if (bodyLine.text.length > 64) throw new AgeError("header", "stanza line too long");
      body.push(fromBase64(bodyLine.text));
      if (bodyLine.text.length < 64) break;
    }
    stanzas.push({ args, body: Buffer.concat(body) });
  }
}

/**
 * The file key from the first X25519 stanza one of `identities` opens. Other stanza types are
 * skipped; a malformed X25519 stanza is an error.
 */
export function unwrapFileKey(stanzas: Stanza[], identities: Identity[]): Buffer {
  for (const { args, body } of stanzas) {
    if (args[0] !== "X25519") continue;
    if (args.length !== 2) throw new AgeError("header", "malformed X25519 stanza");
    const share = fromBase64(args[1] as string);
    if (share.length !== 32) throw new AgeError("header", "malformed X25519 share");
    if (body.length !== FILE_KEY_BYTES + 16) {
      throw new AgeError("header", "malformed X25519 stanza body");
    }
    for (const identity of identities) {
      let shared: Buffer;
      try {
        shared = x25519(identity.privateKey, share);
      } catch {
        throw new AgeError("header", "X25519 share of low order");
      }
      const wrapKey = hkdf(shared, Buffer.concat([share, identity.publicKey]), X25519_INFO);
      try {
        return open(wrapKey, ZERO_NONCE, body);
      } catch {
        // Not for this identity.
      }
    }
  }
  throw new AgeError("no match", "none of the keys given can open this file");
}

/** Throws unless the header's MAC is right for the file key. */
export function checkMac(header: ParsedHeader, fileKey: Uint8Array): void {
  const expected = mac(fileKey, header.macInput);
  if (!timingSafeEqual(expected, header.mac)) {
    throw new AgeError("hmac", "the file's header has been changed");
  }
}

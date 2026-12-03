import {
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  type KeyObject,
} from "node:crypto";
import { bech32Decode, bech32Encode } from "./bech32";

/**
 * age's X25519 keys (https://age-encryption.org/v1): a recipient `age1…` is a public key that
 * backups are encrypted to; an identity `AGE-SECRET-KEY-1…` is its private key, which the hub
 * never keeps.
 */

const RECIPIENT_PREFIX = "age";
const IDENTITY_PREFIX = "age-secret-key-";
// DER wrappers turning a raw X25519 key into one node:crypto can import (RFC 8410).
const PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");
const SPKI = Buffer.from("302a300506032b656e032100", "hex");

export type Identity = {
  privateKey: KeyObject;
  /** The matching public key, raw: part of the X25519 stanza's HKDF salt. */
  publicKey: Buffer;
};

export const publicKeyObject = (raw: Uint8Array): KeyObject =>
  createPublicKey({ key: Buffer.concat([SPKI, raw]), format: "der", type: "spki" });

const rawPublicKey = (key: KeyObject): Buffer =>
  createPublicKey(key).export({ format: "der", type: "spki" }).subarray(SPKI.length);

/** X25519. Throws when the result is all zeros (a low-order share), as age requires. */
export function x25519(privateKey: KeyObject, publicKey: Uint8Array): Buffer {
  return diffieHellman({ privateKey, publicKey: publicKeyObject(publicKey) });
}

function decodeKey(text: string, prefix: string): Buffer | undefined {
  try {
    const decoded = bech32Decode(text);
    return decoded.prefix === prefix && decoded.data.length === 32 ? decoded.data : undefined;
  } catch {
    return undefined;
  }
}

/** The raw public key in an `age1…` recipient. Throws a message fit for the owner otherwise. */
export function parseRecipient(text: string): Buffer {
  const key = decodeKey(text, RECIPIENT_PREFIX);
  if (key && text === text.toLowerCase()) return key;
  // Never repeat what looks like a private key, even a mistyped one: it would end up in a log.
  if (decodeKey(text, IDENTITY_PREFIX) || /^age-secret-key-/i.test(text)) {
    throw new Error(
      "this is an age private key (AGE-SECRET-KEY-1…): give the hub its public key (age1…) and keep the private key off the hub",
    );
  }
  throw new Error(`"${text}" is not an age public key (age1…)`);
}

export const formatRecipient = (publicKey: Uint8Array): string =>
  bech32Encode(RECIPIENT_PREFIX, publicKey);

/** An `AGE-SECRET-KEY-1…` identity. The message never repeats the key. */
export function parseIdentity(text: string): Identity {
  const scalar = decodeKey(text, IDENTITY_PREFIX);
  if (!scalar || text !== text.toUpperCase()) {
    throw new Error("not an age private key (AGE-SECRET-KEY-1…)");
  }
  const privateKey = createPrivateKey({
    key: Buffer.concat([PKCS8, scalar]),
    format: "der",
    type: "pkcs8",
  });
  return { privateKey, publicKey: rawPublicKey(privateKey) };
}

/** The recipient (`age1…`) of an identity. */
export const recipientOf = (identity: Identity): string => formatRecipient(identity.publicKey);

/**
 * The identities in an age key file, as `age-keygen` writes them: one per line, with `#`
 * comments and blank lines ignored.
 */
export function parseIdentityFile(text: string): Identity[] {
  const identities: Identity[] = [];
  for (const [index, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    try {
      identities.push(parseIdentity(line));
    } catch {
      throw new Error(`line ${index + 1} of the key file is not an age private key`);
    }
  }
  if (identities.length === 0) throw new Error("the key file holds no age private key");
  return identities;
}

/** A new key pair, written the way `age-keygen` writes it. */
export function generateKeyFile(at: Date = new Date()): { file: string; recipient: string } {
  const { privateKey } = generateKeyPairSync("x25519");
  const scalar = Buffer.from(privateKey.export({ format: "jwk" }).d as string, "base64url");
  const identity = bech32Encode(IDENTITY_PREFIX, scalar).toUpperCase();
  const recipient = formatRecipient(rawPublicKey(privateKey));
  const created = at.toISOString().replace(/\.\d+Z$/, "Z");
  return {
    file: `# created: ${created}\n# public key: ${recipient}\n${identity}\n`,
    recipient,
  };
}

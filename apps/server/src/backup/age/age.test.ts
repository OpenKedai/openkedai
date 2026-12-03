import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { describe, expect, it } from "vitest";
import {
  AgeDecryptor,
  AgeEncryptor,
  AgeError,
  CHUNK,
  decryptStream,
  encryptStream,
  generateKeyFile,
  type Identity,
  parseIdentity,
  parseIdentityFile,
  parseRecipient,
  recipientOf,
} from "./index";

// A CCTV test identity, and its recipient as `age-keygen -y` prints it.
const CCTV_IDENTITY = "AGE-SECRET-KEY-1EGTZVFFV20835NWYV6270LXYVK2VKNX2MMDKWYKLMGR48UAWX40Q2P2LM0";
const CCTV_RECIPIENT = "age1xmwwc06ly3ee5rytxm9mflaz2u56jjj36s0mypdrwsvlul66mv4q47ryef";

function newKey(): { identity: Identity; recipient: string } {
  const { file, recipient } = generateKeyFile();
  return { identity: parseIdentityFile(file)[0] as Identity, recipient };
}

/** Encrypts in writes of `step` bytes. */
function encrypt(data: Buffer, recipients: string[], step = 10_000): Buffer {
  const out: Buffer[] = [];
  const encryptor = new AgeEncryptor(recipients);
  for (let at = 0; at < data.length; at += step) {
    encryptor.write(data.subarray(at, at + step), (b) => out.push(b));
  }
  encryptor.end((b) => out.push(b));
  return Buffer.concat(out);
}

function decrypt(file: Buffer, identities: Identity[], step = 9_999): Buffer {
  const out: Buffer[] = [];
  const decryptor = new AgeDecryptor(identities);
  for (let at = 0; at < file.length; at += step) {
    decryptor.write(file.subarray(at, at + step), (b) => out.push(b));
  }
  decryptor.end((b) => out.push(b));
  return Buffer.concat(out);
}

function failure(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof AgeError) return error.kind;
    throw error;
  }
  return "success";
}

/** Where the payload starts: after the header's MAC line and the 16-byte nonce. */
const payloadStart = (file: Buffer) => file.indexOf("\n", file.indexOf("\n---") + 1) + 1 + 16;

describe("age keys", () => {
  it("reads a known identity and gives the recipient real age gives", () => {
    expect(recipientOf(parseIdentity(CCTV_IDENTITY))).toBe(CCTV_RECIPIENT);
    expect(parseRecipient(CCTV_RECIPIENT)).toHaveLength(32);
  });

  it("makes a key file the way age-keygen does", () => {
    const { file, recipient } = generateKeyFile(new Date("2026-10-29T08:00:00.123Z"));
    const lines = file.split("\n");
    expect(lines[0]).toBe("# created: 2026-10-29T08:00:00Z");
    expect(lines[1]).toBe(`# public key: ${recipient}`);
    expect(lines[2]).toMatch(/^AGE-SECRET-KEY-1[0-9A-Z]{58}$/);
    expect(recipient).toMatch(/^age1[0-9a-z]{58}$/);
    const [identity] = parseIdentityFile(file);
    expect(identity && recipientOf(identity)).toBe(recipient);
    // A new key each time.
    expect(generateKeyFile().recipient).not.toBe(recipient);
  });

  it("refuses what isn't a recipient, and says so when given the private key instead", () => {
    expect(() => parseRecipient("age1notakey")).toThrow(/not an age public key/);
    expect(() => parseRecipient(CCTV_RECIPIENT.toUpperCase())).toThrow(/not an age public key/);
    expect(() => parseRecipient(CCTV_IDENTITY)).toThrow(/private key.*keep the private key off/);
    // Even mistyped, a private key is never repeated in the message.
    const mistyped = `${CCTV_IDENTITY.slice(0, -1)}X`;
    expect(() => parseRecipient(mistyped)).toThrow(/^this is an age private key/);
    expect(() => parseIdentity(CCTV_RECIPIENT)).toThrow(/not an age private key/);
    expect(() => parseIdentity(CCTV_IDENTITY.toLowerCase())).toThrow(/not an age private key/);
  });

  it("reads key files with comments and several keys, never echoing a key in an error", () => {
    const other = generateKeyFile();
    const file = `# created: today\n\n${CCTV_IDENTITY}\r\n${other.file}`;
    expect(parseIdentityFile(file).map(recipientOf)).toEqual([CCTV_RECIPIENT, other.recipient]);
    expect(() => parseIdentityFile("# nothing\n")).toThrow(/holds no age private key/);
    const broken = `${CCTV_IDENTITY.slice(0, -1)}X`;
    let message = "";
    try {
      parseIdentityFile(`# key\n${broken}\n`);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe("line 2 of the key file is not an age private key");
  });
});

describe("age encryption", () => {
  const { identity, recipient } = newKey();

  it("round-trips payloads around the 64 KiB chunk size", () => {
    for (const size of [0, 1, CHUNK - 1, CHUNK, CHUNK + 1, 2 * CHUNK, 3 * CHUNK + 5]) {
      const data = randomBytes(size);
      const file = encrypt(data, [recipient]);
      // Header, nonce, then one sealed chunk per 64 KiB; an empty payload is one empty chunk,
      // and a payload that fills its chunks exactly ends on a full chunk, not an empty one.
      const chunks = Math.max(1, Math.ceil(size / CHUNK));
      expect(file.length - payloadStart(file), `size ${size}`).toBe(size + chunks * 16);
      expect(decrypt(file, [identity]).equals(data)).toBe(true);
      // Delivered one byte at a time, or all at once.
      if (size < 3) expect(decrypt(file, [identity], 1).equals(data)).toBe(true);
      expect(decrypt(file, [identity], file.length + 1).equals(data)).toBe(true);
    }
  });

  it("writes a standard header with one X25519 stanza per recipient", () => {
    const second = newKey();
    const file = encrypt(Buffer.from("hello"), [recipient, second.recipient]);
    const header = file.subarray(0, file.indexOf("\n---")).toString("latin1").split("\n");
    expect(header[0]).toBe("age-encryption.org/v1");
    expect(header.filter((line) => line.startsWith("-> X25519 "))).toHaveLength(2);
    // Each wrapped file key is a 32-byte body: one 43-character line.
    expect(header.filter((line) => /^[A-Za-z0-9+/]{43}$/.test(line))).toHaveLength(2);
    // Either key opens it.
    expect(decrypt(file, [identity]).toString()).toBe("hello");
    expect(decrypt(file, [second.identity]).toString()).toBe("hello");
    // A fresh file key and nonce each time.
    expect(encrypt(Buffer.from("hello"), [recipient])).not.toEqual(
      encrypt(Buffer.from("hello"), [recipient]),
    );
  });

  it("needs a recipient", () => {
    expect(() => new AgeEncryptor([])).toThrow(/no recipients/);
    expect(() => new AgeEncryptor(["age1nope"])).toThrow(/not an age public key/);
  });

  it("says no match for the wrong key, and opens with the right one among several", () => {
    const file = encrypt(randomBytes(1000), [recipient]);
    expect(failure(() => decrypt(file, [newKey().identity]))).toBe("no match");
    expect(decrypt(file, [newKey().identity, identity])).toHaveLength(1000);
  });

  it("notices a changed header", () => {
    const file = encrypt(randomBytes(1000), [recipient]);
    // Another recipient's stanza slipped in: the MAC no longer matches.
    const at = file.indexOf("\n---") + 1;
    const extra = Buffer.from("-> grease\n\n");
    const changed = Buffer.concat([file.subarray(0, at), extra, file.subarray(at)]);
    expect(failure(() => decrypt(changed, [identity]))).toBe("hmac");
    expect(failure(() => decrypt(Buffer.from("not age\n"), [identity]))).toBe("header");
    expect(failure(() => decrypt(Buffer.alloc(0), [identity]))).toBe("header");
  });

  it("notices a changed, cut or extended payload, in any chunk", () => {
    const data = randomBytes(2 * CHUNK + 100);
    const file = encrypt(data, [recipient]);
    const start = payloadStart(file);
    for (const offset of [0, CHUNK + 20, file.length - start - 1]) {
      const changed = Buffer.from(file);
      changed[start + offset] = (changed[start + offset] as number) ^ 1;
      expect(
        failure(() => decrypt(changed, [identity])),
        `byte ${offset}`,
      ).toBe("payload");
    }
    // Cut after the first chunk, or one byte short, or with a byte more.
    const cut = file.subarray(0, start + CHUNK + 16);
    expect(failure(() => decrypt(cut, [identity]))).toBe("payload");
    expect(failure(() => decrypt(file.subarray(0, -1), [identity]))).toBe("payload");
    expect(failure(() => decrypt(Buffer.concat([file, Buffer.from([0])]), [identity]))).toBe(
      "payload",
    );
    // Without the payload at all.
    expect(failure(() => decrypt(file.subarray(0, start), [identity]))).toBe("payload");
    expect(failure(() => decrypt(file.subarray(0, start - 1), [identity]))).toBe("header");
  });

  it("streams: a large payload through Node streams in small pieces", async () => {
    const data = randomBytes(5 * CHUNK + 12_345);
    const pieces = function* () {
      for (let at = 0; at < data.length; at += 4_096) yield data.subarray(at, at + 4_096);
    };
    const encrypted: Buffer[] = [];
    await pipeline(Readable.from(pieces()), encryptStream([recipient]), async (source) => {
      for await (const chunk of source) encrypted.push(chunk as Buffer);
    });
    const decrypted: Buffer[] = [];
    await pipeline(
      Readable.from([Buffer.concat(encrypted)]),
      decryptStream([identity]),
      async (s) => {
        for await (const chunk of s) decrypted.push(chunk as Buffer);
      },
    );
    expect(Buffer.concat(decrypted).equals(data)).toBe(true);
    // Errors come out of the stream.
    await expect(
      pipeline(
        Readable.from([Buffer.concat(encrypted)]),
        decryptStream([newKey().identity]),
        async (s) => {
          for await (const _ of s) {
            // drain
          }
        },
      ),
    ).rejects.toThrow(/none of the keys/);
  });
});

import { randomBytes } from "node:crypto";
import { Transform } from "node:stream";
import {
  AgeError,
  checkMac,
  encodeHeader,
  FILE_KEY_BYTES,
  hkdf,
  open,
  parseHeader,
  seal,
  unwrapFileKey,
  x25519Stanza,
} from "./header";
import type { Identity } from "./keys";

/**
 * age's payload: a 16-byte nonce, then the data in 64 KiB chunks, each sealed with
 * ChaCha20-Poly1305 under a key derived from the file key and that nonce (STREAM). Only one
 * chunk is held in memory at a time, so a database of any size streams through.
 */

export const CHUNK = 64 * 1024;
const TAG = 16;
const SEALED_CHUNK = CHUNK + TAG;

const payloadKey = (fileKey: Uint8Array, nonce: Uint8Array) => hkdf(fileKey, nonce, "payload");

/** The chunk's nonce: an 11-byte big-endian counter, then 1 on the last chunk. */
function chunkNonce(counter: number, last: boolean): Buffer {
  const nonce = Buffer.alloc(12);
  nonce.writeUIntBE(counter, 5, 6);
  nonce[11] = last ? 1 : 0;
  return nonce;
}

/** Bytes waiting to be cut into chunks, without copying them on every write. */
class Pending {
  private parts: Buffer[] = [];
  length = 0;

  add(data: Buffer): void {
    this.parts.push(data);
    this.length += data.length;
  }

  all(): Buffer {
    if (this.parts.length > 1) this.parts = [Buffer.concat(this.parts)];
    return this.parts[0] ?? Buffer.alloc(0);
  }

  take(bytes: number): Buffer {
    const all = this.all();
    this.parts = [all.subarray(bytes)];
    this.length -= bytes;
    return all.subarray(0, bytes);
  }
}

type Emit = (data: Buffer) => void;

/** Encrypts to one or more `age1…` recipients. Write the data, then `end`. */
export class AgeEncryptor {
  private readonly key: Buffer;
  private start: Buffer | undefined;
  private readonly pending = new Pending();
  private counter = 0;

  constructor(recipients: string[]) {
    if (recipients.length === 0) throw new Error("age: no recipients");
    const fileKey = randomBytes(FILE_KEY_BYTES);
    const nonce = randomBytes(16);
    const header = encodeHeader(
      recipients.map((recipient) => x25519Stanza(fileKey, recipient)),
      fileKey,
    );
    this.start = Buffer.concat([header, nonce]);
    this.key = payloadKey(fileKey, nonce);
  }

  private begin(emit: Emit): void {
    if (this.start) emit(this.start);
    this.start = undefined;
  }

  write(data: Buffer, emit: Emit): void {
    this.begin(emit);
    this.pending.add(data);
    // A full chunk is sealed once more data follows it: the last chunk may be full.
    while (this.pending.length > CHUNK) {
      emit(seal(this.key, chunkNonce(this.counter++, false), this.pending.take(CHUNK)));
    }
  }

  end(emit: Emit): void {
    this.begin(emit);
    const rest = this.pending.take(this.pending.length);
    emit(seal(this.key, chunkNonce(this.counter++, true), rest));
  }
}

/** Decrypts with one or more identities. Throws an `AgeError` at the first problem. */
export class AgeDecryptor {
  private readonly pending = new Pending();
  private fileKey: Buffer | undefined;
  private key: Buffer | undefined;
  private counter = 0;
  private done = false;

  private readonly identities: Identity[];

  constructor(identities: Identity[]) {
    this.identities = identities;
  }

  write(data: Buffer, emit: Emit): void {
    this.pending.add(data);
    this.advance(false, emit);
  }

  end(emit: Emit): void {
    this.advance(true, emit);
  }

  private advance(ended: boolean, emit: Emit): void {
    if (!this.fileKey) {
      const header = parseHeader(this.pending.all(), ended);
      if (!header) return;
      const fileKey = unwrapFileKey(header.stanzas, this.identities);
      checkMac(header, fileKey);
      this.pending.take(header.length);
      this.fileKey = fileKey;
    }
    if (!this.key) {
      if (this.pending.length < 16) {
        if (ended) throw new AgeError("header", "the payload's nonce is missing");
        return;
      }
      this.key = payloadKey(this.fileKey, this.pending.take(16));
    }
    // A chunk with more after it is a middle chunk, or a last one followed by stray bytes.
    while (this.pending.length > SEALED_CHUNK) {
      if (this.done) throw new AgeError("payload", "data after the end of the file");
      emit(this.openChunk(this.pending.take(SEALED_CHUNK), "either"));
    }
    if (!ended) return;
    if (this.done) {
      if (this.pending.length > 0) throw new AgeError("payload", "data after the end of the file");
      return;
    }
    const rest = this.pending.take(this.pending.length);
    if (rest.length === 0) {
      throw new AgeError(
        "payload",
        this.counter === 0 ? "the file has no payload" : "the file is cut short",
      );
    }
    if (rest.length < TAG) throw new AgeError("payload", "the last chunk is cut short");
    if (rest.length === TAG && this.counter > 0) {
      throw new AgeError("payload", "the last chunk is empty");
    }
    emit(this.openChunk(rest, rest.length === SEALED_CHUNK ? "either" : "last"));
    if (!this.done) throw new AgeError("payload", "the file is cut short");
  }

  /** Opens a chunk as a middle chunk, else as the last; a short chunk can only be the last. */
  private openChunk(sealed: Buffer, as: "either" | "last"): Buffer {
    const key = this.key as Buffer;
    if (as === "either") {
      try {
        const plain = open(key, chunkNonce(this.counter, false), sealed);
        this.counter++;
        return plain;
      } catch {
        // Perhaps a full last chunk.
      }
    }
    try {
      const plain = open(key, chunkNonce(this.counter, true), sealed);
      this.counter++;
      this.done = true;
      return plain;
    } catch {
      throw new AgeError("payload", "a chunk of the file has been changed or damaged");
    }
  }
}

function transformOf(coder: AgeEncryptor | AgeDecryptor): Transform {
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      try {
        coder.write(chunk, (data) => this.push(data));
        callback();
      } catch (error) {
        callback(error as Error);
      }
    },
    flush(callback) {
      try {
        coder.end((data) => this.push(data));
        callback();
      } catch (error) {
        callback(error as Error);
      }
    },
  });
}

/** A stream encrypting what goes through it to `recipients` (`age1…`), in age's format. */
export const encryptStream = (recipients: string[]): Transform =>
  transformOf(new AgeEncryptor(recipients));

/** A stream decrypting an age file with `identities`. */
export const decryptStream = (identities: Identity[]): Transform =>
  transformOf(new AgeDecryptor(identities));

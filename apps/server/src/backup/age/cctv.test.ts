import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { AgeDecryptor, AgeError, parseIdentity } from "./index";

// The C2SP CCTV age vectors that apply to X25519 files (see testdata/README.md).
const DIR = join(import.meta.dirname, "testdata");

const EXPECT: Record<string, AgeError["kind"] | "success"> = {
  success: "success",
  "header failure": "header",
  "no match": "no match",
  "HMAC failure": "hmac",
  "payload failure": "payload",
};

function readVector(name: string) {
  const raw = readFileSync(join(DIR, name));
  const split = raw.indexOf("\n\n");
  const fields = raw
    .toString("utf8", 0, split)
    .split("\n")
    .map((line) => [line.slice(0, line.indexOf(": ")), line.slice(line.indexOf(": ") + 2)]);
  const get = (key: string) => fields.filter(([k]) => k === key).map(([, v]) => v as string);
  const body = raw.subarray(split + 2);
  return {
    expect: EXPECT[get("expect")[0] as string],
    payload: get("payload")[0],
    identities: get("identity"),
    file: get("compressed")[0] === "zlib" ? inflateSync(body) : body,
  };
}

/** Decrypts in pieces of `step` bytes, keeping whatever was released before an error. */
function decrypt(vector: ReturnType<typeof readVector>, step: number) {
  const released: Buffer[] = [];
  const emit = (data: Buffer) => released.push(data);
  const decryptor = new AgeDecryptor(vector.identities.map(parseIdentity));
  let outcome: string = "success";
  try {
    for (let at = 0; at < vector.file.length; at += step) {
      decryptor.write(vector.file.subarray(at, at + step), emit);
    }
    decryptor.end(emit);
  } catch (error) {
    if (!(error instanceof AgeError)) throw error;
    outcome = error.kind;
  }
  const hash = createHash("sha256").update(Buffer.concat(released)).digest("hex");
  return { outcome, hash };
}

const names = readdirSync(DIR).filter((name) => !name.includes("."));

describe("the CCTV age test vectors", () => {
  it("has the vectors", () => {
    expect(names.length).toBeGreaterThan(60);
  });

  for (const name of names) {
    it(name, () => {
      const vector = readVector(name);
      expect(vector.expect).toBeDefined();
      // Whole, and a few bytes at a time (as a stream would deliver it).
      for (const step of [vector.file.length || 1, 7, 65_536 + 3]) {
        const { outcome, hash } = decrypt(vector, step);
        expect(outcome, `${name} in steps of ${step}`).toBe(vector.expect);
        // What was released, even before a failure, is what the vector says.
        if (vector.payload) expect(hash).toBe(vector.payload);
      }
    });
  }
});

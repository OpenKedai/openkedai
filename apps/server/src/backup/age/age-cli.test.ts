import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  AgeDecryptor,
  AgeEncryptor,
  CHUNK,
  generateKeyFile,
  parseIdentityFile,
  recipientOf,
} from "./index";

// Round trips with the real age (https://github.com/FiloSottile/age), when it is installed
// (`apt-get install age`, `brew install age`). Skipped otherwise.
const hasAge = spawnSync("age", ["--version"]).status === 0;
const dir = mkdtempSync(join(tmpdir(), "openkedai-age-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function encrypt(data: Buffer, recipients: string[]): Buffer {
  const out: Buffer[] = [];
  const encryptor = new AgeEncryptor(recipients);
  encryptor.write(data, (b) => out.push(b));
  encryptor.end((b) => out.push(b));
  return Buffer.concat(out);
}

function decrypt(file: Buffer, keyFile: string): Buffer {
  const out: Buffer[] = [];
  const decryptor = new AgeDecryptor(parseIdentityFile(keyFile));
  decryptor.write(file, (b) => out.push(b));
  decryptor.end((b) => out.push(b));
  return Buffer.concat(out);
}

const SIZES = [0, 1, CHUNK, CHUNK + 1, 3 * CHUNK, 1_000_000];

describe.skipIf(!hasAge)("with the real age", () => {
  it("opens what OpenKedai encrypts, with a key made by age-keygen", () => {
    const keyPath = join(dir, "age-keygen.txt");
    execFileSync("age-keygen", ["-o", keyPath], { stdio: "ignore" });
    const recipient = execFileSync("age-keygen", ["-y", keyPath]).toString().trim();
    for (const size of SIZES) {
      const data = randomBytes(size);
      const opened = execFileSync("age", ["-d", "-i", keyPath], {
        input: encrypt(data, [recipient]),
        maxBuffer: 10_000_000,
      });
      expect(opened.equals(data), `size ${size}`).toBe(true);
    }
  });

  it("encrypts what OpenKedai opens, to a key made by OpenKedai's keygen", () => {
    const { file, recipient } = generateKeyFile();
    const keyPath = join(dir, "openkedai-key.txt");
    writeFileSync(keyPath, file, { mode: 0o600 });
    // age itself agrees on the public key, and opens files with the key file as written.
    expect(execFileSync("age-keygen", ["-y", keyPath]).toString().trim()).toBe(recipient);
    const [identity] = parseIdentityFile(file);
    expect(identity && recipientOf(identity)).toBe(recipient);
    for (const size of SIZES) {
      const data = randomBytes(size);
      const encrypted = execFileSync("age", ["-r", recipient], {
        input: data,
        maxBuffer: 10_000_000,
      });
      expect(decrypt(encrypted, file).equals(data), `size ${size}`).toBe(true);
      const ours = execFileSync("age", ["-d", "-i", keyPath], {
        input: encrypt(data, [recipient]),
        maxBuffer: 10_000_000,
      });
      expect(ours.equals(data)).toBe(true);
    }
  });
});

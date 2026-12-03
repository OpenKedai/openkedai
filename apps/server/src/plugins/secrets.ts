import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { SettingField } from "@openkedai/plugin-sdk";

const PREFIX = "enc:v1:";

/**
 * Encrypts plugin settings marked secret (API keys, client secrets) before they are stored in a
 * plugin's database, with AES-256-GCM and a key in the data folder (`plugin-secrets.key`). The
 * key is outside the databases and their backups, so a copied backup holds no usable secret.
 */
export class SecretBox {
  private readonly key: Buffer;

  constructor(key: Buffer) {
    if (key.length !== 32) throw new Error("A secret key is 32 bytes");
    this.key = key;
  }

  /** The key file's key, or a new one written there (readable by the hub's user only). */
  static fromFile(path: string): SecretBox {
    if (existsSync(path)) {
      const key = Buffer.from(readFileSync(path, "utf8").trim(), "hex");
      if (key.length === 32) return new SecretBox(key);
      throw new Error(`${path} isn't a secret key; move it away to make a new one`);
    }
    const key = randomBytes(32);
    writeFileSync(path, `${key.toString("hex")}\n`, { mode: 0o600 });
    return new SecretBox(key);
  }

  seal(text: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
  }

  /** The text, or undefined when it was sealed with another key or changed. */
  open(sealed: string): string | undefined {
    const raw = Buffer.from(sealed.slice(PREFIX.length), "base64");
    if (raw.length < 28) return undefined;
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, 12));
      decipher.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    } catch {
      return undefined;
    }
  }
}

export function isSealed(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(PREFIX);
}

const secretKeys = (fields: readonly SettingField[]) =>
  new Set(fields.filter((field) => field.type === "text" && field.secret).map((f) => f.key));

/** Whether stored settings hold a secret that isn't sealed yet. */
export function hasPlainSecrets(
  definition: { settings?: readonly SettingField[] },
  stored: Readonly<Record<string, unknown>>,
): boolean {
  const secret = secretKeys(definition.settings ?? []);
  return Object.entries(stored).some(
    ([key, value]) => secret.has(key) && typeof value === "string" && !isSealed(value),
  );
}

/** Saved settings as stored: secret values sealed (values already sealed stay as they are). */
export function sealSecrets(
  fields: readonly SettingField[],
  saved: Readonly<Record<string, unknown>>,
  box: SecretBox,
): Record<string, unknown> {
  const secret = secretKeys(fields);
  return Object.fromEntries(
    Object.entries(saved).map(([key, value]) => [
      key,
      secret.has(key) && typeof value === "string" && !isSealed(value) ? box.seal(value) : value,
    ]),
  );
}

/**
 * Stored settings as the plugin sees them: secrets opened. A secret that can't be opened (a hub
 * restored without its key file) counts as not set, so the owner enters it again.
 */
export function openSecrets(
  stored: Readonly<Record<string, unknown>>,
  box: SecretBox,
): Record<string, unknown> {
  const opened: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(stored)) {
    if (!isSealed(value)) opened[key] = value;
    else {
      const text = box.open(value);
      if (text !== undefined) opened[key] = text;
    }
  }
  return opened;
}

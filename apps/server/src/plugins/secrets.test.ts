import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { definePlugin, PLUGIN_API_VERSION } from "@openkedai/plugin-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { PluginKernel } from "./kernel";
import { memoryTenants, quietLog, tempDir } from "./kernel.testkit";
import { isSealed, openSecrets, SecretBox, sealSecrets } from "./secrets";
import { openPluginDatabase } from "./storage";

const kernels: PluginKernel[] = [];
afterEach(async () => {
  for (const kernel of kernels.splice(0)) await kernel.stop();
});

const fields = [
  { key: "client_id", type: "text", label: "Client ID" },
  { key: "client_secret", type: "text", label: "Client secret", secret: true },
] as const;

const plugin = definePlugin({
  id: "keys",
  name: "Keys",
  version: "1.0.0",
  apiVersion: PLUGIN_API_VERSION,
  settings: [...fields],
  setup() {},
});

describe("SecretBox", () => {
  it("seals and opens, with a new nonce each time", () => {
    const box = SecretBox.fromFile(join(tempDir(), "plugin-secrets.key"));
    const a = box.seal("sk_test_123");
    expect(isSealed(a)).toBe(true);
    expect(a).not.toContain("sk_test_123");
    expect(box.seal("sk_test_123")).not.toBe(a);
    expect(box.open(a)).toBe("sk_test_123");
  });

  it("keeps its key in a file only the hub's user can read, and refuses a broken one", () => {
    const dir = tempDir();
    const path = join(dir, "plugin-secrets.key");
    const sealed = SecretBox.fromFile(path).seal("x");
    expect(statSync(path).mode & 0o077).toBe(0);
    expect(SecretBox.fromFile(path).open(sealed)).toBe("x");
    writeFileSync(path, "not a key\n");
    expect(() => SecretBox.fromFile(path)).toThrow(/isn't a secret key/);
    expect(() => new SecretBox(Buffer.alloc(16))).toThrow(/32 bytes/);
  });

  it("can't open what another key sealed, or a changed value", () => {
    const sealed = SecretBox.fromFile(join(tempDir(), "a.key")).seal("secret");
    const other = SecretBox.fromFile(join(tempDir(), "b.key"));
    expect(other.open(sealed)).toBeUndefined();
    expect(other.open("enc:v1:AAAA")).toBeUndefined();
    expect(openSecrets({ client_secret: sealed, client_id: "id" }, other)).toEqual({
      client_id: "id",
    });
  });

  it("seals only secret text fields", () => {
    const box = SecretBox.fromFile(join(tempDir(), "plugin-secrets.key"));
    const stored = sealSecrets(fields, { client_id: "id", client_secret: "s", other: 1 }, box);
    expect(stored.client_id).toBe("id");
    expect(stored.other).toBe(1);
    expect(isSealed(stored.client_secret)).toBe(true);
    // Sealing twice leaves a sealed value as it is.
    expect(sealSecrets(fields, stored, box).client_secret).toBe(stored.client_secret);
  });
});

describe("plugin secrets at rest", () => {
  it("stores secrets encrypted, gives plugins the text, and encrypts old plain values", async () => {
    const { space, pluginRoot } = await memoryTenants();
    // A secret saved before encryption existed.
    const before = openPluginDatabase(join(pluginRoot, "keys.sqlite"));
    before.saveSettings({ client_id: "id-1", client_secret: "old-secret" });
    before.close();
    const secrets = SecretBox.fromFile(join(tempDir(), "plugin-secrets.key"));
    const kernel = new PluginKernel({ plugins: [plugin], tenants: space, log: quietLog, secrets });
    kernels.push(kernel);
    await kernel.start();
    const file = () => readFileSync(join(pluginRoot, "keys.sqlite")).toString("latin1");

    expect(kernel.context("t1", "keys")?.settings.client_secret).toBe("old-secret");
    await kernel.stop();
    expect(file()).not.toContain("old-secret");

    await kernel.start();
    expect(kernel.saveSettings("t1", "keys", { client_secret: "new-secret" })).toEqual({
      saved: true,
    });
    expect(kernel.context("t1", "keys")?.settings).toMatchObject({
      client_id: "id-1",
      client_secret: "new-secret",
    });
    expect(kernel.settingsOf("t1", "keys")?.values).toEqual({
      client_id: "id-1",
      client_secret: true,
    });
    await kernel.stop();
    expect(file()).not.toContain("new-secret");
    expect(file()).toContain("id-1");
  });

  it("treats a secret it can't open as not set, and keeps it for the right key", async () => {
    const { space } = await memoryTenants();
    const keyA = join(tempDir(), "a.key");
    const first = new PluginKernel({
      plugins: [plugin],
      tenants: space,
      log: quietLog,
      secrets: SecretBox.fromFile(keyA),
    });
    await first.start();
    first.saveSettings("t1", "keys", { client_id: "id", client_secret: "s" });
    await first.stop();
    const restored = new PluginKernel({
      plugins: [plugin],
      tenants: space,
      log: quietLog,
      secrets: SecretBox.fromFile(join(tempDir(), "b.key")),
    });
    kernels.push(restored);
    await restored.start();
    expect(restored.settingsOf("t1", "keys")?.values).toEqual({
      client_id: "id",
      client_secret: false,
    });
    await restored.stop();
    // The key file comes back: the secret is still there.
    const again = new PluginKernel({
      plugins: [plugin],
      tenants: space,
      log: quietLog,
      secrets: SecretBox.fromFile(keyA),
    });
    kernels.push(again);
    await again.start();
    expect(again.context("t1", "keys")?.settings.client_secret).toBe("s");
  });
});

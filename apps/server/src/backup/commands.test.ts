import { writeFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { tempDir } from "../plugins/kernel.testkit";
import { type Identity, parseIdentityFile, recipientOf } from "./age";
import { type CommandIo, isCommand, runCommand } from "./commands";
import { takeSnapshot } from "./snapshot";

function io(options: { stdin?: string; env?: NodeJS.ProcessEnv } = {}) {
  const out = { stdout: "", stderr: "" };
  const fake: CommandIo = {
    stdout: (text) => {
      out.stdout += text;
    },
    stderr: (text) => {
      out.stderr += text;
    },
    stdin: async () => options.stdin ?? "",
    env: options.env ?? {},
  };
  return { fake, out };
}

describe("server commands (ADR 0031)", () => {
  it("knows its commands, and serves for anything else", () => {
    expect(isCommand("keygen")).toBe(true);
    expect(isCommand("restore")).toBe(true);
    expect(isCommand("--help")).toBe(true);
    expect(isCommand(undefined)).toBe(false);
    expect(isCommand("--inspect")).toBe(false);
  });

  it("keygen prints a private key file on stdout and its public key on stderr", async () => {
    const { fake, out } = io();
    expect(await runCommand(["keygen"], fake)).toBe(0);
    const [identity] = parseIdentityFile(out.stdout);
    const recipient = identity && recipientOf(identity);
    expect(out.stdout).toContain(`# public key: ${recipient}`);
    expect(out.stderr).toContain(`Public key: ${recipient}`);
    expect(out.stderr).toContain(`OPENKEDAI_BACKUP_AGE_RECIPIENT=${recipient}`);
    expect(out.stderr).not.toContain("AGE-SECRET-KEY");
  });

  it("restore reads the key from a file or stdin, into the data folder", async () => {
    const { text: keyText, recipient } = await newKey();

    const source = tempDir();
    const db = new Database(join(source, "hub.sqlite"));
    db.exec("CREATE TABLE t (x); INSERT INTO t VALUES (42);");
    db.close();
    const snapshot = await takeSnapshot(source, {
      at: new Date(),
      serverVersion: "test",
      recipients: [recipient],
    });
    const keyFile = join(tempDir(), "key.txt");
    writeFileSync(keyFile, keyText);

    // From a file, into OPENKEDAI_DATA_DIR.
    const target = tempDir();
    const fromFile = io({ env: { OPENKEDAI_DATA_DIR: target } });
    expect(await runCommand(["restore", snapshot.dir, "--identity", keyFile], fromFile.fake)).toBe(
      0,
    );
    expect(fromFile.out.stdout).toContain(`Restored 1 database into ${target}`);
    const restored = new Database(join(target, "hub.sqlite"), { readonly: true });
    expect(restored.prepare("SELECT x FROM t").get()).toEqual({ x: 42 });
    restored.close();

    // From stdin, into --data; the database it replaces is moved aside.
    const fromStdin = io({ stdin: keyText });
    expect(
      await runCommand(["restore", snapshot.dir, "-i", "-", "--data", target], fromStdin.fake),
    ).toBe(0);
    expect(fromStdin.out.stdout).toContain("The databases they replace are in");
  });

  it("restore explains what's missing or wrong", async () => {
    const source = tempDir();
    new Database(join(source, "hub.sqlite")).close();
    const snapshot = await takeSnapshot(source, {
      at: new Date(),
      serverVersion: "test",
      recipients: [(await newKey()).recipient],
    });
    const run = async (args: string[], stdin?: string) => {
      const { fake, out } = io({ stdin, env: { OPENKEDAI_DATA_DIR: tempDir() } });
      return { code: await runCommand(args, fake), ...out };
    };
    expect(await run(["restore", snapshot.dir])).toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/encrypted to age1.*--identity/),
    });
    expect(await run(["restore", snapshot.dir, "--identity", "/nowhere/key.txt"])).toMatchObject({
      code: 1,
      stderr: "Can't read the key file /nowhere/key.txt\n",
    });
    expect(await run(["restore", snapshot.dir, "-i", "-"], "not a key\n")).toMatchObject({
      code: 1,
      stderr: "line 1 of the key file is not an age private key\n",
    });
    expect(await run(["restore", snapshot.dir, "-i", "-"], (await newKey()).text)).toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/none of the keys given can open/),
    });
    expect(await run(["restore"])).toMatchObject({
      code: 2,
      stderr: expect.stringContaining("Usage"),
    });
    expect(await run(["restore", "a", "b"])).toMatchObject({ code: 2 });
    expect(await run(["restore", "a", "--force"])).toMatchObject({ code: 1 });
    expect(await run(["keygen", "extra"])).toMatchObject({ code: 2 });
    expect(await run(["help"])).toMatchObject({
      code: 0,
      stderr: expect.stringContaining("keygen"),
    });
  });
});

/** A key file made by `keygen`, and its public key. */
async function newKey(): Promise<{ text: string; recipient: string }> {
  const { fake, out } = io();
  await runCommand(["keygen"], fake);
  return { text: out.stdout, recipient: recipientOf(parseIdentityFile(out.stdout)[0] as Identity) };
}

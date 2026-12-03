import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { generateKeyFile, parseIdentityFile } from "./age";
import { restoreSnapshot } from "./restore";

/**
 * The server's commands besides serving (ADR 0031), run as
 * `node apps/server/dist/main.js <command>` from the packaged server's folder.
 */

const USAGE = `Usage: node apps/server/dist/main.js [command]

With no command, the hub starts. Commands:

  keygen
      Prints a new age key pair for encrypted backups. The private key goes to stdout:
      save it somewhere safe, away from the hub. Its public key (age1…) goes to stderr:
      set OPENKEDAI_BACKUP_AGE_RECIPIENT to it. age-keygen makes the same keys.

  restore <snapshot folder> [--identity <key file>] [--data <data folder>]
      Puts a snapshot back into the data folder (OPENKEDAI_DATA_DIR, default ./data).
      Stop the hub first. An encrypted snapshot needs its private key: --identity reads
      it from a file, or from stdin with --identity -. The key is never stored.
`;

export type CommandIo = {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  stdin: () => Promise<string>;
  env: NodeJS.ProcessEnv;
};

const processIo: CommandIo = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  stdin: async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  },
  env: process.env,
};

/** Whether the server was started with a command rather than to serve. */
export const isCommand = (arg: string | undefined): boolean =>
  arg !== undefined && ["keygen", "restore", "help", "--help", "-h"].includes(arg);

/** Runs a command; gives the exit code. */
export async function runCommand(argv: string[], io: CommandIo = processIo): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === "keygen" && rest.length === 0) return keygen(io);
    if (command === "restore") return await restore(rest, io);
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 1;
  }
  io.stderr(USAGE);
  return command === "help" || command === "--help" || command === "-h" ? 0 : 2;
}

function keygen(io: CommandIo): number {
  const { file, recipient } = generateKeyFile();
  io.stdout(file);
  io.stderr(
    `Public key: ${recipient}\nSet OPENKEDAI_BACKUP_AGE_RECIPIENT=${recipient} on the hub. Keep the private key (on stdout) somewhere safe, away from the hub: only it opens the backups.\n`,
  );
  return 0;
}

async function restore(args: string[], io: CommandIo): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      identity: { type: "string", short: "i" },
      data: { type: "string" },
    },
  });
  const [snapshotDir] = positionals;
  if (!snapshotDir || positionals.length > 1) {
    io.stderr(USAGE);
    return 2;
  }
  let identities: ReturnType<typeof parseIdentityFile> | undefined;
  if (values.identity !== undefined) {
    const text =
      values.identity === "-"
        ? await io.stdin()
        : await readFile(values.identity, "utf8").catch(() => {
            throw new Error(`Can't read the key file ${values.identity}`);
          });
    identities = parseIdentityFile(text);
  }
  const dataDir = values.data ?? (io.env.OPENKEDAI_DATA_DIR || "./data");
  const result = await restoreSnapshot({ snapshotDir, dataDir, identities });
  const count = result.restored.length;
  io.stdout(`Restored ${count} ${count === 1 ? "database" : "databases"} into ${dataDir}:\n`);
  for (const path of result.restored) io.stdout(`  ${path}\n`);
  if (result.asideDir) {
    io.stdout(`The databases they replace are in ${result.asideDir}.\n`);
  }
  io.stdout(
    "Start the hub. Devices notice it was restored and send the sales made since the snapshot again.\n",
  );
  return 0;
}

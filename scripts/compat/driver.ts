/**
 * Talks to a checkout's `scripts/compat/device.ts` (contract in that file, ADR 0036): one child
 * process running that checkout's own TypeScript, one JSON line per request and answer.
 */
import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

/** The contract this test needs from the devices' side. */
export const NEEDED_CONTRACT = 1;

export type Answer = { id: number; ok: boolean; error?: string; diagnosis?: string[] } & Record<
  string,
  unknown
>;

/** A request the devices' side refused or failed, with its own words for why. */
export class StepError extends Error {
  readonly diagnosis: string[];
  constructor(message: string, diagnosis: string[] = []) {
    super(message);
    this.name = "StepError";
    this.diagnosis = diagnosis;
  }
}

export type Driver = {
  contract: number;
  call(cmd: string, args?: Record<string, unknown>): Promise<Answer>;
  close(): Promise<void>;
};

/** The checkout's own tsx, or this one's when it has none. */
function tsxFor(root: string, fallbackRoot: string): string {
  const own = join(root, "node_modules/.bin/tsx");
  return existsSync(own) ? own : join(fallbackRoot, "node_modules/.bin/tsx");
}

export async function startDriver(options: {
  /** The checkout whose devices run (its scripts/compat/device.ts and everything it imports). */
  root: string;
  /** This checkout, for tsx if the other has none. */
  fallbackRoot: string;
  logFile: string;
  timeoutMs?: number;
}): Promise<Driver> {
  const log = createWriteStream(options.logFile, { flags: "a" });
  const child = spawn(tsxFor(options.root, options.fallbackRoot), ["scripts/compat/device.ts"], {
    cwd: options.root,
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr.pipe(log, { end: false });
  child.stdin.on("error", () => undefined); // it exited: the pending call says so
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));

  const waiting = new Map<number, (answer: Answer) => void>();
  let hello: ((contract: number) => void) | undefined;
  const helloSeen = new Promise<number>((resolve) => {
    hello = resolve;
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    log.write(`< ${line}\n`);
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line);
    } catch {
      return; // not ours
    }
    if (message.hello === "openkedai-compat-device") hello?.(Number(message.contract));
    const resolve = waiting.get(Number(message.id));
    if (resolve) {
      waiting.delete(Number(message.id));
      resolve(message as Answer);
    }
  });

  const died = exited.then((code) => {
    throw new StepError(`The devices' process exited (code ${code}); see ${options.logFile}`);
  });
  died.catch(() => undefined);
  const contract = await Promise.race([helloSeen, died]);

  let next = 1;
  return {
    contract,
    async call(cmd, args = {}) {
      const id = next++;
      const line = JSON.stringify({ id, cmd, ...args });
      log.write(`> ${line}\n`);
      const answer = new Promise<Answer>((resolve) => waiting.set(id, resolve));
      child.stdin.write(`${line}\n`);
      const timeoutMs = options.timeoutMs ?? 60_000;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new StepError(`No answer to ${cmd} within ${timeoutMs / 1000} s`)),
          timeoutMs,
        );
      });
      try {
        const result = await Promise.race([answer, died, timeout]);
        if (!result.ok) throw new StepError(result.error ?? "failed", result.diagnosis);
        return result;
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      if (child.exitCode === null) {
        child.stdin.write(`${JSON.stringify({ id: next++, cmd: "close" })}\n`);
        const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
        await exited;
        clearTimeout(timer);
      }
      log.end();
    },
  };
}

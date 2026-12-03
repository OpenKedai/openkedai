import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createWriteStream, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");

/** A real hub for the stress test and the resource budget: the built server, or the image. */
export type HubRunner = {
  url: string;
  /** Starts the hub and waits for `/health`; resolves with how long that took. */
  start(): Promise<number>;
  /** The hub's process id on this machine, to read its memory and CPU from /proc. */
  pid(): number;
  /** Ends the hub at once (SIGKILL) or gracefully (SIGTERM). */
  stop(signal?: "SIGKILL" | "SIGTERM"): Promise<void>;
};

async function waitForHealth(url: string, timeoutMs = 20_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    if (Date.now() > until) throw new Error(`The hub at ${url} didn't answer /health`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/**
 * The server built by `pnpm build`, run with `node` as the installer runs it. `root` is the
 * checkout it was built in: this one by default, another release's for the compatibility test.
 */
export function nodeHub(options: {
  root?: string;
  dataDir: string;
  port: number;
  env?: Record<string, string>;
  logFile: string;
}): HubRunner {
  const url = `http://127.0.0.1:${options.port}`;
  let child: ChildProcess | undefined;
  const log = createWriteStream(options.logFile, { flags: "a" });
  return {
    url,
    async start() {
      const started = performance.now();
      child = spawn(process.execPath, ["apps/server/dist/main.js"], {
        cwd: options.root ?? root,
        env: {
          ...process.env,
          NODE_ENV: "production",
          OPENKEDAI_DATA_DIR: options.dataDir,
          OPENKEDAI_HOST: "127.0.0.1",
          PORT: String(options.port),
          OPENKEDAI_MDNS: "off",
          ...options.env,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout?.pipe(log, { end: false });
      child.stderr?.pipe(log, { end: false });
      await waitForHealth(url);
      return performance.now() - started;
    },
    pid() {
      if (!child?.pid) throw new Error("The hub isn't running");
      return child.pid;
    },
    async stop(signal = "SIGTERM") {
      const running = child;
      if (!running || running.exitCode !== null) return;
      const exited = new Promise((resolve) => running.once("exit", resolve));
      running.kill(signal);
      await exited;
      child = undefined;
    },
  };
}

/** The Docker image, with its data in a named volume. */
export function dockerHub(options: {
  image: string;
  volume: string;
  port: number;
  env?: Record<string, string>;
}): HubRunner {
  const url = `http://127.0.0.1:${options.port}`;
  const name = `openkedai-sim-${options.port}`;
  const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
  return {
    url,
    async start() {
      try {
        docker("rm", "-f", name);
      } catch {
        // no leftover container
      }
      const env = Object.entries({ OPENKEDAI_MDNS: "off", ...options.env }).flatMap(
        ([key, value]) => ["-e", `${key}=${value}`],
      );
      const started = performance.now();
      docker(
        "run",
        "-d",
        "--name",
        name,
        "-p",
        `127.0.0.1:${options.port}:8080`,
        "-v",
        `${options.volume}:/data`,
        ...env,
        options.image,
      );
      await waitForHealth(url);
      return performance.now() - started;
    },
    pid() {
      return Number(docker("inspect", "-f", "{{.State.Pid}}", name));
    },
    async stop(signal = "SIGTERM") {
      try {
        if (signal === "SIGKILL") docker("kill", name);
        else docker("stop", name);
        docker("rm", "-f", name);
      } catch {
        // already gone
      }
    },
  };
}

/** Resident memory of a process, in MB. */
export function rssMb(pid: number): number {
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  const kb = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0);
  return kb / 1024;
}

/** CPU time a process has used so far, in seconds (user + system). */
export function cpuSeconds(pid: number): number {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  // Fields after the command name, which is in parentheses and may contain spaces.
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const ticks = Number(fields[11]) + Number(fields[12]);
  return ticks / 100; // USER_HZ is 100 on Linux
}

/** A free TCP port on this machine. */
export async function freePort(): Promise<number> {
  const { createServer } = await import("node:net");
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

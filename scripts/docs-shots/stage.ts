/**
 * The stage for the docs screenshots (scripts/docs-shots.ts): a real hub on a temporary data
 * folder, the POS app's web export served the way a device reaches the hub, and the address the
 * guides use, `http://192.168.1.20:8080`, for every browser page.
 *
 * - The hub is the built server (`pnpm build`), started with `clock.ts` preloaded so the script
 *   sets its clock.
 * - The POS's web export is served with /api and the live WebSocket passed through to the hub,
 *   on one origin, as on a device.
 * - Two small HTTP proxies answer for 192.168.1.20:8080: one leads to the POS's server (for POS
 *   pages), one to the hub (for the back office, kitchen display and guest page). Pages then show
 *   the address a shop would type, not a port on this machine.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, request as httpRequest, type Server } from "node:http";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { TIME_ZONE } from "./clock.ts";

const root = join(import.meta.dirname, "../..");

/** The hub's address as the guides write it. */
export const HUB_ADDRESS = "http://192.168.1.20:8080";
/** The public https:// address QR ordering needs (ADR 0028); a reserved example name. */
export const PUBLIC_URL = "https://pos.kedaikopi.example";
export const SETUP_CODE = "K7QM-2XPA";

/** Ports of our own (8390 and up), clear of the smoke tests'. */
export const PORTS = { hub: 8390, pos: 8391, posProxy: 8392, hubProxy: 8393, myinvois: 8394 };

export type Stage = {
  /** The hub on this machine, for API calls from the script. */
  hubUrl: string;
  /** Proxy servers for browser contexts: POS pages, and everything the hub serves. */
  proxies: { pos: string; hub: string };
  /** Moves the hub's clock; resolves once the hub has it. */
  setHubClock(time: number): Promise<void>;
  close(): Promise<void>;
};

export async function startStage(options: { posWeb: string; clock: number }): Promise<Stage> {
  const data = mkdtempSync(join(tmpdir(), "openkedai-docs-shots-"));
  const hubUrl = `http://127.0.0.1:${PORTS.hub}`;
  const hub: ChildProcess = spawn(
    process.execPath,
    ["--import", join(import.meta.dirname, "clock.ts"), join(root, "apps/server/dist/main.js")],
    {
      env: {
        ...process.env,
        TZ: TIME_ZONE,
        DOCS_SHOTS_CLOCK: String(options.clock),
        PORT: String(PORTS.hub),
        OPENKEDAI_HOST: "127.0.0.1",
        OPENKEDAI_DATA_DIR: data,
        OPENKEDAI_SETUP_CODE: SETUP_CODE,
        OPENKEDAI_MDNS: "off",
        OPENKEDAI_HUB_NAME: "Kedai hub",
        OPENKEDAI_PUBLIC_URL: `${PUBLIC_URL},${HUB_ADDRESS}`,
        OPENKEDAI_LOG_LEVEL: "warn",
        OPENKEDAI_MYINVOIS_API_URL: `http://127.0.0.1:${PORTS.myinvois}`,
      },
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    },
  );
  const stopHub = () => hub.exitCode === null && hub.kill();
  process.once("exit", stopHub);
  await waitFor(`${hubUrl}/health`);

  const pos = servePos(options.posWeb);
  const posProxy = addressProxy(PORTS.posProxy, PORTS.pos);
  const hubProxy = addressProxy(PORTS.hubProxy, PORTS.hub);

  return {
    hubUrl,
    proxies: {
      pos: `http://127.0.0.1:${PORTS.posProxy}`,
      hub: `http://127.0.0.1:${PORTS.hubProxy}`,
    },
    setHubClock: (time) =>
      new Promise((resolve, reject) => {
        const answer = (message: { docsShotsClockSet?: boolean }) => {
          if (!message?.docsShotsClockSet) return;
          hub.off("message", answer);
          resolve();
        };
        hub.on("message", answer);
        hub.send({ docsShotsClock: time }, (error) => error && reject(error));
      }),
    close: async () => {
      for (const server of [pos, posProxy, hubProxy]) server.close();
      if (hub.exitCode === null) {
        hub.kill();
        await new Promise((resolve) => hub.once("exit", resolve));
      }
      rmSync(data, { recursive: true, force: true });
    },
  };
}

async function waitFor(url: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Nothing answered at ${url}`);
}

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".css": "text/css",
  ".png": "image/png",
  ".ttf": "font/ttf",
};

/** Passes a raw upgrade (the live WebSocket) through to `port`. */
function tunnelUpgrade(port: number, head: string, socket: Socket, rest: Buffer) {
  const upstream = connect(port, "127.0.0.1", () => {
    upstream.write(head);
    upstream.write(rest);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
}

function rawHead(method: string, path: string, headers: NodeJS.Dict<string | string[]>) {
  const lines = Object.entries(headers).map(([key, value]) => `${key}: ${value}`);
  return `${method} ${path} HTTP/1.1\r\n${lines.join("\r\n")}\r\n\r\n`;
}

/** The POS's web export, with /api and the live socket passed to the hub. */
function servePos(dist: string): Server {
  const server = createServer(async (request, response) => {
    const url = request.url ?? "/";
    if (url.startsWith("/api/")) {
      const upstream = httpRequest(
        {
          host: "127.0.0.1",
          port: PORTS.hub,
          path: url,
          method: request.method,
          headers: request.headers,
        },
        (answer) => {
          response.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(response);
        },
      );
      upstream.on("error", () => response.writeHead(502).end());
      request.pipe(upstream);
      return;
    }
    // expo-sqlite on the web needs cross-origin isolation.
    response.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    const path = join(dist, decodeURIComponent(new URL(url, "http://x").pathname));
    try {
      const body = await readFile(path);
      response.setHeader("Content-Type", TYPES[extname(path)] ?? "application/octet-stream");
      response.end(body);
    } catch {
      response.setHeader("Content-Type", "text/html");
      response.end(await readFile(join(dist, "index.html")));
    }
  }).listen(PORTS.pos, "127.0.0.1");
  server.on("upgrade", (request, socket, head) =>
    tunnelUpgrade(
      PORTS.hub,
      rawHead(request.method ?? "GET", request.url ?? "/", request.headers),
      socket as Socket,
      head,
    ),
  );
  return server;
}

/**
 * An HTTP proxy that sends every request, whatever its host, to `target` on this machine:
 * plain requests in absolute form, and CONNECT tunnels (Chromium's WebSockets through a proxy).
 */
function addressProxy(port: number, target: number): Server {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://x");
    const upstream = httpRequest(
      {
        host: "127.0.0.1",
        port: target,
        path: `${url.pathname}${url.search}`,
        method: request.method,
        headers: request.headers,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    upstream.on("error", () => response.writeHead(502).end());
    request.pipe(upstream);
  }).listen(port, "127.0.0.1");
  server.on("connect", (_request, socket: Socket, head) => {
    const upstream = connect(target, "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://x");
    tunnelUpgrade(
      target,
      rawHead(request.method ?? "GET", `${url.pathname}${url.search}`, request.headers),
      socket as Socket,
      head,
    );
  });
  return server;
}

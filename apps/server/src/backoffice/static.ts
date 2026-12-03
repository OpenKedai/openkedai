import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { FastifyInstance } from "fastify";
import { fail } from "../messages";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Serves the back office (`apps/web`, built to static files) on the same port
 * as the API (ADR 0011), the kitchen display at `/kds` (ADR 0026), the guests' QR
 * ordering page at `/guest/` (ADR 0028) and the customer display at `/display` (ADR 0041). Unknown
 * paths get `index.html`, so the browser's router handles them. Built assets have content hashes and are cached for a
 * year; `index.html` is never cached, so an update shows at once.
 */
export function serveBackOffice(app: FastifyInstance, webDir: string): void {
  const root = normalize(webDir);
  const built = existsSync(join(root, "index.html"));
  if (!built) app.log.warn({ webDir }, "The back office isn't built; serving the API only");

  app.get("/*", async (request, reply) => {
    const path = decodeURIComponent(request.url.split("?")[0] ?? "/");
    if (path.startsWith("/api/") || path === "/api" || path.startsWith("/guest/api/")) {
      return reply.code(404).send(fail("server.noSuchRoute"));
    }
    if (!built) {
      return reply
        .type("text/html; charset=utf-8")
        .send(
          "<!doctype html><title>OpenKedai</title><p>The back office isn't built. Run <code>pnpm build</code>.</p>",
        );
    }
    const file = normalize(join(root, path));
    if (file.startsWith(root + sep) && (await isFile(file))) {
      const immutable = path.startsWith("/assets/");
      return reply
        .type(TYPES[extname(file)] ?? "application/octet-stream")
        .header("cache-control", immutable ? "public, max-age=31536000, immutable" : "no-cache")
        .send(await readFile(file));
    }
    const page =
      path === "/kds" || path.startsWith("/kds/")
        ? "kds.html"
        : path === "/display" || path.startsWith("/display/")
          ? "display.html"
          : path === "/guest" || path.startsWith("/guest/")
            ? "guest.html"
            : "index.html";
    return reply
      .type(TYPES[".html"] as string)
      .header("cache-control", "no-cache")
      .send(await readFile(join(root, page)));
  });
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { serveBackOffice } from "./backoffice/static";
import { GUEST_CSP } from "./guest";
import { tempDir } from "./plugins/kernel.testkit";
import { API_CSP, PERMISSIONS_POLICY, pageCsp, registerSecurityHeaders } from "./security-headers";

const apps: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

function hub(enabled = true) {
  const dir = tempDir();
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Back office</title>");
  writeFileSync(join(dir, "kds.html"), "<!doctype html><title>Kitchen</title>");
  writeFileSync(join(dir, "guest.html"), "<!doctype html><title>Order</title>");
  writeFileSync(join(dir, "assets", "app-1234.js"), "console.log(1)");
  const app = buildApp({ logger: false });
  apps.push(app);
  registerSecurityHeaders(app, { enabled });
  app.get("/api/hub", async () => ({ ok: true }));
  app.get("/api/ext/daily-tally/page", async (_request, reply) =>
    reply.type("text/html; charset=utf-8").send("<p>plugin page</p>"),
  );
  app.get("/api/ext/strict/page", async (_request, reply) =>
    reply.header("content-security-policy", "default-src 'self'").type("text/html").send("<p>"),
  );
  // The guest area sets its own headers (apps/server/src/guest/index.ts).
  app.addHook("onSend", async (request, reply, payload) => {
    if (request.url.startsWith("/guest")) reply.header("content-security-policy", GUEST_CSP);
    return payload;
  });
  serveBackOffice(app, dir);
  return app;
}

describe("security headers", () => {
  it("gives the back office and kitchen display a strict policy with the hub's own WebSocket", async () => {
    const app = hub();
    for (const url of ["/", "/menu/products", "/kds"]) {
      const response = await app.inject({ url, headers: { host: "10.0.0.2:8080" } });
      expect(response.headers["content-type"]).toMatch(/text\/html/);
      const csp = String(response.headers["content-security-policy"]);
      expect(csp).toBe(pageCsp("10.0.0.2:8080"));
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'self';");
      expect(csp).toContain("connect-src 'self' ws://10.0.0.2:8080 wss://10.0.0.2:8080");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("unsafe");
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      expect(response.headers["x-frame-options"]).toBe("DENY");
      expect(response.headers["referrer-policy"]).toBe("same-origin");
      expect(response.headers["permissions-policy"]).toBe(PERMISSIONS_POLICY);
      expect(response.headers["strict-transport-security"]).toBeUndefined();
    }
  });

  it("never puts a strange Host into the policy", async () => {
    expect(pageCsp("evil; script-src *")).toContain("connect-src 'self';");
    expect(pageCsp(undefined)).toContain("connect-src 'self';");
    expect(pageCsp("[fd00::2]:8080")).toContain("ws://[fd00::2]:8080");
    expect(pageCsp("pos.example.my")).toContain("wss://pos.example.my");
  });

  it("locks API answers and built files down to nothing", async () => {
    const app = hub();
    for (const url of ["/api/hub", "/api/nothing", "/assets/app-1234.js", "/health"]) {
      const response = await app.inject(url);
      expect(response.headers["content-security-policy"], url).toBe(API_CSP);
      expect(response.headers["x-content-type-options"], url).toBe("nosniff");
    }
  });

  it("leaves the guest page's own policy and plugin pages alone", async () => {
    const app = hub();
    const guest = await app.inject("/guest/T1");
    expect(guest.headers["content-security-policy"]).toBe(GUEST_CSP);
    const plugin = await app.inject("/api/ext/daily-tally/page");
    expect(plugin.headers["content-security-policy"]).toBeUndefined();
    expect(plugin.headers["x-frame-options"]).toBeUndefined();
    expect(plugin.headers["x-content-type-options"]).toBe("nosniff");
    const strict = await app.inject("/api/ext/strict/page");
    expect(strict.headers["content-security-policy"]).toBe("default-src 'self'");
  });

  it("sends none when a proxy in front sets them (OPENKEDAI_SECURITY_HEADERS=off)", async () => {
    const response = await hub(false).inject("/");
    expect(response.headers["content-security-policy"]).toBeUndefined();
    expect(response.headers["x-frame-options"]).toBeUndefined();
  });
});

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { tempDir } from "../plugins/kernel.testkit";
import { serveBackOffice } from "./static";

const apps: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

function appServing(webDir: string) {
  const app = buildApp({ logger: false });
  apps.push(app);
  app.get("/api/hub", async () => ({ ok: true }));
  serveBackOffice(app, webDir);
  return app;
}

describe("serveBackOffice", () => {
  it("serves built files, falls back to index.html for the app's routes, and keeps out of /api", async () => {
    const dir = tempDir();
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>Back office</title>");
    writeFileSync(join(dir, "kds.html"), "<!doctype html><title>Kitchen</title>");
    writeFileSync(join(dir, "display.html"), "<!doctype html><title>Customer display</title>");
    writeFileSync(join(dir, "assets", "app-1234.js"), "console.log(1)");
    writeFileSync(join(dir, "..", "secret.txt"), "no");
    const app = appServing(dir);

    const index = await app.inject("/");
    expect(index.headers["content-type"]).toMatch(/text\/html/);
    expect(index.headers["cache-control"]).toBe("no-cache");
    const asset = await app.inject("/assets/app-1234.js");
    expect(asset.body).toBe("console.log(1)");
    expect(asset.headers["cache-control"]).toContain("immutable");
    expect((await app.inject("/menu/products")).body).toContain("Back office");
    expect((await app.inject("/kds")).body).toContain("Kitchen");
    expect((await app.inject("/kds/")).body).toContain("Kitchen");
    expect((await app.inject("/kdsx")).body).toContain("Back office");
    expect((await app.inject("/display")).body).toContain("Customer display");
    expect((await app.inject("/display/")).body).toContain("Customer display");
    expect((await app.inject("/displays")).body).toContain("Back office");
    expect((await app.inject("/../secret.txt")).body).not.toBe("no");
    expect((await app.inject("/%2e%2e/secret.txt")).body).not.toBe("no");
    expect((await app.inject("/api/nothing")).statusCode).toBe(404);
    expect((await app.inject("/api/hub")).json()).toEqual({ ok: true });
  });

  it("says so when the back office isn't built", async () => {
    const app = appServing(join(tempDir(), "missing"));
    expect((await app.inject("/")).body).toContain("isn't built");
  });
});

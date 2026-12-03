import { createHubClient, HubError } from "@openkedai/api-client";
import { HUB_API_VERSION } from "@openkedai/sync";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registerMessages } from "../messages";
import { registerHubHttp } from "./http";
import { startHub } from "./hub.testkit";

const apps: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

/** A hub that serves versions 2 and 3, as one would for a release after a bump. */
async function rangeHub() {
  const app = Fastify({ logger: false });
  apps.push(app);
  registerMessages(app);
  registerHubHttp(app, { apiVersion: 3, minApiVersion: 2 });
  app.get("/api/hub", async () => ({ apiVersion: 3, minApiVersion: 2 }));
  app.get("/api/catalog", async () => ({ ok: true }));
  return app;
}

const ask = (app: Awaited<ReturnType<typeof rangeHub>>, url: string, version?: string) =>
  app.inject({
    method: "GET",
    url,
    headers: { ...(version !== undefined && { "x-openkedai-api": version }) },
  });

describe("the API versions a hub serves (ADR 0035)", () => {
  it("serves every version in its range, and requests without the header", async () => {
    const app = await rangeHub();
    for (const version of ["2", "3", undefined]) {
      const answer = await ask(app, "/api/catalog", version);
      expect(answer.statusCode).toBe(200);
    }
  });

  it("tells an app older than its range to update the app, and a newer one the hub", async () => {
    const app = await rangeHub();
    const old = await ask(app, "/api/catalog", "1");
    expect(old.statusCode).toBe(426);
    expect(old.json()).toEqual({
      error: "This hub no longer works with this version of the app. Update the app.",
      update: "app",
    });
    const newer = await ask(app, "/api/catalog", "4");
    expect(newer.statusCode).toBe(426);
    expect(newer.json()).toEqual({
      error: "This app is newer than the hub. Update the hub.",
      update: "hub",
    });
    // Not a version at all: whatever sent it is no app this hub serves.
    expect((await ask(app, "/api/catalog", "two")).json()).toMatchObject({ update: "app" });
  });

  it("says it in the request's language", async () => {
    const app = await rangeHub();
    const answer = await app.inject({
      method: "GET",
      url: "/api/catalog",
      headers: { "x-openkedai-api": "1", "accept-language": "ms" },
    });
    expect(answer.json()).toEqual({
      error: "Hab ini tidak lagi berfungsi dengan versi aplikasi ini. Kemas kini aplikasi.",
      update: "app",
    });
  });

  it("describes itself to any version, so a device can read the range", async () => {
    const app = await rangeHub();
    for (const version of ["1", "4"]) {
      const answer = await ask(app, "/api/hub?x=1", version);
      expect(answer.statusCode).toBe(200);
      expect(answer.json()).toEqual({ apiVersion: 3, minApiVersion: 2 });
    }
  });

  it("leaves routes outside the API alone", async () => {
    const app = await rangeHub();
    app.get("/kds", async () => "page");
    expect((await ask(app, "/kds", "1")).statusCode).toBe(200);
  });
});

describe("the api-client against the real hub", () => {
  it("reads the hub's range and features, and reports which side to update", async () => {
    const h = await startHub();
    apps.push(h.app);
    const info = await createHubClient({ baseUrl: h.url }).info();
    expect(info.minApiVersion).toBeLessThanOrEqual(info.apiVersion);
    expect(info.features).toEqual([
      "qr-orders",
      "integrated-payments",
      "customer-display",
      "stock",
    ]);
    const tooNew = await fetch(`${h.url}/api/devices/me`, {
      headers: { "x-openkedai-api": String(HUB_API_VERSION + 1) },
    });
    expect(tooNew.status).toBe(426);
    expect(await tooNew.json()).toMatchObject({ update: "hub" });

    // A client of another version: the hub's 426 becomes a `version` error naming the side.
    const failing = createHubClient({
      baseUrl: h.url,
      fetch: (url, init) =>
        fetch(url, { method: init.method, headers: { ...init.headers, "x-openkedai-api": "0" } }),
    });
    const error = await failing.me().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HubError);
    expect(error).toMatchObject({ kind: "version", status: 426, update: "app" });
  });
});

describe("the real hub after the retail channel (ADR 0038)", () => {
  it("serves API 2 only: an app speaking version 1 is told to update", async () => {
    const h = await startHub();
    apps.push(h.app);
    const info = await createHubClient({ baseUrl: h.url }).info();
    expect(info).toMatchObject({ apiVersion: 2, minApiVersion: 2 });
    const old = await fetch(`${h.url}/api/events?after=0`, {
      headers: { "x-openkedai-api": "1" },
    });
    expect(old.status).toBe(426);
    expect(await old.json()).toMatchObject({ update: "app" });
    // Version 2 gets past the version check (here to the missing device token).
    const current = await fetch(`${h.url}/api/events?after=0`, {
      headers: { "x-openkedai-api": "2" },
    });
    expect(current.status).toBe(401);
  });
});

describe("the customer display's routes (ADR 0041)", () => {
  it("honour the API range like every other route", async () => {
    const h = await startHub();
    apps.push(h.app);
    const routes: [string, string][] = [
      ["POST", "/api/display/pairing"],
      ["POST", "/api/admin/display/pairing"],
      ["POST", "/api/display/pair"],
      ["POST", "/api/display/state"],
      ["GET", "/api/display"],
      ["GET", "/api/display/qr"],
      ["POST", "/api/admin/products/next-code"],
    ];
    for (const [method, path] of routes) {
      const answer = await fetch(`${h.url}${path}`, {
        method,
        headers: { "x-openkedai-api": "1" },
      });
      expect(answer.status, path).toBe(426);
    }
  });
});

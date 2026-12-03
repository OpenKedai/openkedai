import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";

describe("server", () => {
  const app = buildApp();
  afterAll(() => app.close());

  it("reports health", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });
});

import { createTranslator } from "@openkedai/i18n";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { fail } from "./messages";

const apps: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function app() {
  const built = buildApp({ logger: false });
  apps.push(built);
  built.get("/api/missing", async (_request, reply) =>
    reply.code(404).send(fail("server.menu.taxCode", { code: "X" })),
  );
  built.get("/api/plugin", async (_request, reply) =>
    reply.code(400).send({ error: "server.but-a-plugin's own words", extra: 1 }),
  );
  return built;
}

describe("error answers", () => {
  it("speak the language the request asks for", async () => {
    const zh = await app().inject({
      url: "/api/missing",
      headers: { "accept-language": "zh-CN,zh;q=0.9,en;q=0.8" },
    });
    expect(zh.json()).toEqual({
      error: createTranslator("zh-Hans")("server.menu.taxCode", { code: "X" }),
    });
    const ms = await app().inject({ url: "/api/missing", headers: { "accept-language": "ms-MY" } });
    expect(ms.json().error).toBe(createTranslator("ms")("server.menu.taxCode", { code: "X" }));
  });

  it("fall back to English, and leave other messages alone", async () => {
    const plain = await app().inject({ url: "/api/missing", headers: { "accept-language": "fr" } });
    expect(plain.json()).toEqual({ error: "Unknown tax code X" });
    const other = await app().inject({ url: "/api/plugin" });
    expect(other.json()).toEqual({ error: "server.but-a-plugin's own words", extra: 1 });
  });
});

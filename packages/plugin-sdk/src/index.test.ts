import { describe, expect, it } from "vitest";
import {
  definePlugin,
  isPluginResponse,
  PLUGIN_API_VERSION,
  PluginHttpError,
  respond,
} from "./index";

describe("plugin-sdk", () => {
  it("returns the definition unchanged", () => {
    const plugin = { id: "hello", name: "Hello", version: "1.0.0", apiVersion: PLUGIN_API_VERSION };
    expect(definePlugin(plugin)).toBe(plugin);
  });

  it("marks responses so the server can tell them from plain bodies", () => {
    const response = respond(201, { ok: true }, { "x-a": "1" });
    expect(isPluginResponse(response)).toBe(true);
    expect(response).toMatchObject({ status: 201, body: { ok: true }, headers: { "x-a": "1" } });
    expect(respond(204).headers).toEqual({});
    for (const body of [{ status: 201 }, null, "text", 3])
      expect(isPluginResponse(body)).toBe(false);
  });

  it("carries an HTTP status on errors", () => {
    const error = new PluginHttpError(404, "No such order");
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: "PluginHttpError", status: 404, message: "No such order" });
  });
});

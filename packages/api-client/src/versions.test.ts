import { HUB_API_VERSION, hubFeatures } from "@openkedai/sync";
import { describe, expect, it } from "vitest";
import { checkCompatible, createHubClient } from "./hub";
import { type FetchLike, HubError } from "./runtime";

const V = HUB_API_VERSION;
const base = { serverVersion: "1", name: "Kedai hub", claimed: true };

/** A hub that answers every request with `status` and `body`. */
function answering(status: number, body: unknown): FetchLike {
  return async () => ({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
}

describe("which hubs this app works with (ADR 0035)", () => {
  it("decides for every place the app's version can sit against the hub's range", () => {
    const cases: [{ apiVersion: number; minApiVersion?: number }, "app" | "hub" | undefined][] = [
      [{ apiVersion: V, minApiVersion: V }, undefined],
      // A newer hub that still serves this app's version.
      [{ apiVersion: V + 1, minApiVersion: V }, undefined],
      // A newer hub that no longer does.
      [{ apiVersion: V + 2, minApiVersion: V + 1 }, "app"],
      // An older hub.
      [{ apiVersion: V - 1, minApiVersion: V - 1 }, "hub"],
      // Without a minimum: its own version only.
      [{ apiVersion: V }, undefined],
      [{ apiVersion: V + 1 }, "app"],
      [{ apiVersion: V - 1 }, "hub"],
    ];
    for (const [range, update] of cases) {
      const check = () => checkCompatible({ ...base, ...range });
      if (!update) {
        expect(check).not.toThrow();
        continue;
      }
      expect(check).toThrow(HubError);
      try {
        check();
      } catch (error) {
        expect(error).toMatchObject({ kind: "version", update });
        expect((error as Error).message).toMatch(
          update === "app" ? /Update the app/ : /Update the hub/,
        );
      }
    }
  });

  it("reads an older hub's info, without a minimum or features, as its own version and none", async () => {
    const client = createHubClient({
      baseUrl: "http://hub",
      fetch: answering(200, { apiVersion: V, ...base, hubId: "hub-a" }),
    });
    const info = await client.info();
    expect(info).toEqual({ apiVersion: V, ...base, hubId: "hub-a" });
    expect(() => checkCompatible(info)).not.toThrow();
    expect(hubFeatures(info)).toEqual([]);
  });

  it("reads a newer hub's features it doesn't know without refusing the answer", async () => {
    const client = createHubClient({
      baseUrl: "http://hub",
      fetch: answering(200, {
        apiVersion: V + 1,
        minApiVersion: V,
        features: ["qr-orders", "stock-counts"],
        ...base,
      }),
    });
    const info = await client.info();
    expect(info.features).toEqual(["qr-orders", "stock-counts"]);
    expect(hubFeatures(info)).toEqual(["qr-orders"]);
  });

  it("turns the hub's 426 into a version error that names the side to update", async () => {
    for (const update of ["app", "hub"] as const) {
      const client = createHubClient({
        baseUrl: "http://hub",
        fetch: answering(426, { error: "Update", update }),
      });
      await expect(client.me()).rejects.toMatchObject({ kind: "version", status: 426, update });
    }
    const unsaid = createHubClient({ baseUrl: "http://hub", fetch: answering(426, {}) });
    const error = await unsaid.me().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ kind: "version", update: undefined });
    // Only a 426 says which side to update.
    const refused = createHubClient({
      baseUrl: "http://hub",
      fetch: answering(400, { error: "No", update: "app" }),
    });
    await expect(refused.me()).rejects.toMatchObject({ kind: "rejected", update: undefined });
  });
});

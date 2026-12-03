import { HUB_API_VERSION } from "@openkedai/sync";
import { SETUP_CODE } from "../hub/hub.testkit";

/** A browser in tests: keeps the session cookie and sends JSON like the back office does. */
export function browser(baseUrl: string) {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, headers = true) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(headers && { "x-openkedai-api": String(HUB_API_VERSION) }),
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(cookie && { cookie }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0] as string;
    if (cookie.endsWith("=")) cookie = "";
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    // biome-ignore lint/suspicious/noExplicitAny: test helper, callers check shapes.
    return { status: response.status, json: json as any, text, headers: response.headers };
  };
  return {
    get: (path: string) => call("GET", path),
    post: (path: string, body: unknown = {}, headers = true) => call("POST", path, body, headers),
    put: (path: string, body: unknown) => call("PUT", path, body),
    patch: (path: string, body: unknown) => call("PATCH", path, body),
    delete: (path: string) => call("DELETE", path),
    get cookie() {
      return cookie;
    },
  };
}

export type Browser = ReturnType<typeof browser>;

export const wizard = (overrides: { email?: string; name?: string; pin?: string } = {}) => ({
  setupCode: SETUP_CODE,
  shop: {
    name: overrides.name ?? "Kedai Kopi Aminah",
    address: "1 Jalan Ampang, Kuala Lumpur",
    phone: "",
    taxRegistrationNumber: "W10-1808-31000001",
    pricing: "exclusive",
    serviceChargeBasisPoints: 1000,
  },
  owner: {
    name: "Aminah",
    pin: overrides.pin ?? "1234",
    email: overrides.email ?? "aminah@example.my",
    password: "kopi-o-kosong",
  },
  sampleMenu: true,
});

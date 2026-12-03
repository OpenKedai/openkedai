import { describe, expect, it } from "vitest";
import { gunzipJson, gzipJson, isGzip } from "./gzip";
import {
  CODE_ALPHABET,
  formatPairingCode,
  isPairingCode,
  newPairingCode,
  normalizeHubAddress,
  pairingLink,
  parsePairingLink,
} from "./pairing";

describe("pairing codes", () => {
  it("are 8 characters without look-alikes, typed any way", () => {
    let calls = 0;
    // Bytes ≥ 240 are skipped so every character is equally likely.
    const bytes = (n: number) => {
      calls += 1;
      return Uint8Array.from({ length: n }, (_, i) => (calls === 1 && i === 0 ? 250 : i * 31));
    };
    const code = newPairingCode(bytes);
    expect(code).toHaveLength(8);
    expect([...code].every((c) => CODE_ALPHABET.includes(c))).toBe(true);
    expect(calls).toBe(2);
    expect(formatPairingCode(code.toLowerCase())).toBe(`${code.slice(0, 4)}-${code.slice(4)}`);
    expect(isPairingCode(` ${code.slice(0, 4)}-${code.slice(4).toLowerCase()} `)).toBe(true);
    expect(isPairingCode("K7QM-2XP0")).toBe(false);
    expect(isPairingCode("K7QM")).toBe(false);
    expect(formatPairingCode("abc")).toBe("ABC");
  });

  it("travel in a QR link with the hub's addresses", () => {
    const link = pairingLink("k7qm-2xpa", ["http://192.168.1.20:8080", "http://hub.local:8080"]);
    expect(link).toBe(
      "openkedai://pair?c=K7QM2XPA&h=http%3A%2F%2F192.168.1.20%3A8080,http%3A%2F%2Fhub.local%3A8080",
    );
    expect(parsePairingLink(link)).toEqual({
      code: "K7QM2XPA",
      addresses: ["http://192.168.1.20:8080", "http://hub.local:8080"],
    });
    expect(parsePairingLink("https://example.com")).toBeNull();
    expect(parsePairingLink("openkedai://pair?c=K7QM2XPA")).toBeNull();
    expect(parsePairingLink("openkedai://pair?c=nope&h=x")).toBeNull();
    expect(parsePairingLink("openkedai://pair?")).toBeNull();
  });

  it("read hub addresses the way people type them", () => {
    expect(normalizeHubAddress("192.168.1.20")).toBe("http://192.168.1.20:8080");
    expect(normalizeHubAddress(" Hub.Local:9000/ ")).toBe("http://hub.local:9000");
    expect(normalizeHubAddress("https://POS.example.my")).toBe("https://pos.example.my");
    expect(normalizeHubAddress("http://hub.local")).toBe("http://hub.local");
    for (const bad of ["", "two words", "ftp://x", "http://x/path"]) {
      expect(normalizeHubAddress(bad), bad).toBeNull();
    }
  });
});

describe("gzip", () => {
  it("round-trips JSON and is recognised", () => {
    const value = { events: [{ id: "x", text: "Teh tarik 中" }] };
    const bytes = gzipJson(value);
    expect(isGzip(bytes)).toBe(true);
    expect(isGzip(new Uint8Array([123]))).toBe(false);
    expect(gunzipJson(bytes)).toEqual(value);
  });
});

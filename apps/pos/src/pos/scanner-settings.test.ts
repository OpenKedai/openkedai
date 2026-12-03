import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { malaysia } from "@openkedai/country-my";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, describe, expect, it } from "vitest";
import { loadPosContext } from "./context";
import {
  DEFAULT_DEVICE_SCANNER,
  idleFor,
  loadScanner,
  parseScanner,
  saveScanner,
} from "./scanner-settings";
import { setUp } from "./setup";

const dir = mkdtempSync(join(tmpdir(), "openkedai-scanner-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the device's scanner settings", () => {
  it("works out of the box: on, Enter, 50 ms, nothing stripped", () => {
    expect(parseScanner(undefined)).toEqual(DEFAULT_DEVICE_SCANNER);
    expect(DEFAULT_DEVICE_SCANNER).toMatchObject({
      enabled: true,
      terminator: "enter",
      maxGapMs: 50,
      idleMs: 120,
      prefix: "",
      suffix: "",
    });
  });

  it("falls back field by field on damaged or strange values", () => {
    expect(parseScanner("{not json")).toEqual(DEFAULT_DEVICE_SCANNER);
    expect(parseScanner("[1,2]")).toEqual(DEFAULT_DEVICE_SCANNER);
    const read = parseScanner(
      JSON.stringify({ enabled: false, terminator: "space", maxGapMs: -3, prefix: 7, suffix: "#" }),
    );
    expect(read).toEqual({ ...DEFAULT_DEVICE_SCANNER, enabled: false, suffix: "#" });
  });

  it("keeps prefixes short and the silence longer than the gap", () => {
    expect(parseScanner(JSON.stringify({ prefix: "ABCDEFGHIJK" })).prefix).toBe("ABCDEFGH");
    expect(parseScanner(JSON.stringify({ maxGapMs: 120 })).idleMs).toBe(idleFor(120));
    expect(parseScanner(JSON.stringify({ maxGapMs: 120, idleMs: 60 })).idleMs).toBe(121);
    expect(idleFor(50)).toBe(120);
  });

  it("is stored on the device", async () => {
    let shop: OpenDatabase | null = null;
    try {
      shop = await openDatabase(join(dir, "shop.sqlite"));
      await setUp(shop.db, malaysia, {
        outletName: "Kedai",
        ownerName: "Aminah",
        pin: "1234",
        taxRegistrationNumber: null,
        sampleMenu: false,
      });
      const ctx = await loadPosContext(shop.db, shop.events, malaysia);
      if (!ctx) throw new Error("not set up");
      expect(await loadScanner(ctx)).toEqual(DEFAULT_DEVICE_SCANNER);
      const saved = await saveScanner(ctx, {
        ...DEFAULT_DEVICE_SCANNER,
        terminator: "tab",
        prefix: "]E0",
        maxGapMs: 80,
        idleMs: idleFor(80),
      });
      expect(await loadScanner(ctx)).toEqual(saved);
      expect(saved).toMatchObject({ terminator: "tab", prefix: "]E0", maxGapMs: 80, idleMs: 150 });
    } finally {
      shop?.close();
    }
  });
});

import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tempDir } from "../plugins/kernel.testkit";
import {
  createDisplayPairingCode,
  displayAccess,
  displayWasRemoved,
  findDisplay,
  issueDisplayToken,
  revokeDisplay,
  useDisplayPairingCode,
} from "./display-tokens";
import { HubRegistry } from "./registry";

const registries: HubRegistry[] = [];
afterEach(() => {
  for (const registry of registries.splice(0)) registry.close();
});

function open() {
  const registry = new HubRegistry(join(tempDir(), "hub.sqlite"));
  registries.push(registry);
  return registry;
}

const now = new Date("2026-12-02T06:00:00Z");
const display = { tenantId: "t1", deviceId: "d-display", registerId: "d-till" };

describe("display tokens (ADR 0041)", () => {
  it("are never device tokens, and the other way round", () => {
    const registry = open();
    const token = issueDisplayToken(registry.sqlite, display, now);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(findDisplay(registry.sqlite, token, now)).toEqual(display);
    expect(registry.findDevice(token, now)).toBeUndefined();
    const deviceToken = registry.issueToken({ tenantId: "t1", deviceId: "d-till" }, now);
    expect(findDisplay(registry.sqlite, deviceToken, now)).toBeUndefined();
    expect(findDisplay(registry.sqlite, "", now)).toBeUndefined();
  });

  it("pair only with display pairing codes, once, for 10 minutes", () => {
    const registry = open();
    const deviceCode = registry.createPairingCode("t1", now).code;
    expect(useDisplayPairingCode(registry.sqlite, deviceCode, now)).toBeUndefined();
    const { code } = createDisplayPairingCode(registry.sqlite, "t1", "d-till", now);
    expect(registry.usePairingCode(code, now)).toBeUndefined();
    expect(useDisplayPairingCode(registry.sqlite, code.toLowerCase(), now)).toEqual({
      tenantId: "t1",
      registerId: "d-till",
    });
    expect(useDisplayPairingCode(registry.sqlite, code, now)).toBeUndefined();
    const late = createDisplayPairingCode(registry.sqlite, "t1", "d-till", now).code;
    const after = new Date(now.getTime() + 10 * 60_000 + 1);
    expect(useDisplayPairingCode(registry.sqlite, late, after)).toBeUndefined();
  });

  it("stop working when the display is removed, and say so", () => {
    const registry = open();
    const token = issueDisplayToken(registry.sqlite, display, now);
    expect(displayAccess(registry.sqlite, "t1")).toEqual([
      { deviceId: "d-display", registerId: "d-till", removedAt: null, lastSeenAt: null },
    ]);
    expect(displayWasRemoved(registry.sqlite, token)).toBe(false);
    revokeDisplay(registry.sqlite, "t1", "d-display", now);
    expect(findDisplay(registry.sqlite, token, now)).toBeUndefined();
    expect(displayWasRemoved(registry.sqlite, token)).toBe(true);
    expect(displayWasRemoved(registry.sqlite, "")).toBe(false);
    expect(displayAccess(registry.sqlite, "t1")[0]?.removedAt).toBe(now.toISOString());
    expect(displayAccess(registry.sqlite, "t2")).toEqual([]);
  });
});

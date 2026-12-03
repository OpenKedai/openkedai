import { getLocalSetting, setLocalSetting } from "@openkedai/db";
import type { PosContext } from "./context";
import { DEFAULT_SCANNER, type ScannerSettings, TERMINATORS } from "./key-scanner";

/**
 * This device's keyboard scanner (M15 Part 3), kept on the device: scanners are plugged into one
 * till, not the shop. On by default with Enter, as most scanners ship, so a scanner works out of
 * the box with no setup.
 */
export type DeviceScanner = ScannerSettings & { enabled: boolean };

export const SCANNER_SETTING = "scanner.settings";

export const DEFAULT_DEVICE_SCANNER: DeviceScanner = { ...DEFAULT_SCANNER, enabled: true };

/** The gaps offered in Settings: the default, and two for slow Bluetooth scanners. */
export const GAP_CHOICES = [50, 80, 120] as const;

/** The silence that ends a burst, for a gap: always well over the gap itself. */
export const idleFor = (maxGapMs: number) => Math.max(DEFAULT_SCANNER.idleMs, maxGapMs + 70);

/** Longest prefix or suffix kept: scanners add a few characters, never a sentence. */
export const AFFIX_MAX = 8;

const text = (value: unknown, fallback: string) =>
  typeof value === "string" ? value.slice(0, AFFIX_MAX) : fallback;

const whole = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;

/** Reads the stored JSON, falling back field by field to the defaults. */
export function parseScanner(raw: string | null | undefined): DeviceScanner {
  let stored: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      stored = parsed as Record<string, unknown>;
    }
  } catch {
    // A damaged setting: the defaults.
  }
  const d = DEFAULT_DEVICE_SCANNER;
  const maxGapMs = whole(stored.maxGapMs, 10, 500, d.maxGapMs);
  return {
    enabled: typeof stored.enabled === "boolean" ? stored.enabled : d.enabled,
    terminator: TERMINATORS.find((value) => value === stored.terminator) ?? d.terminator,
    maxGapMs,
    minLength: whole(stored.minLength, 1, 64, d.minLength),
    prefix: text(stored.prefix, d.prefix),
    suffix: text(stored.suffix, d.suffix),
    idleMs: Math.max(whole(stored.idleMs, 20, 2000, idleFor(maxGapMs)), maxGapMs + 1),
  };
}

export async function loadScanner(ctx: PosContext): Promise<DeviceScanner> {
  return parseScanner(await getLocalSetting(ctx.db, SCANNER_SETTING));
}

export async function saveScanner(ctx: PosContext, scanner: DeviceScanner): Promise<DeviceScanner> {
  const clean = parseScanner(JSON.stringify(scanner));
  await setLocalSetting(ctx.db, SCANNER_SETTING, JSON.stringify(clean));
  return clean;
}

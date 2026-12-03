import { normalizeCode } from "@openkedai/core";

/**
 * The camera reports a barcode on every frame it is in view. A code counts once while it stays
 * in view; it counts again once it has been out of view for `windowMs` (scanning again adds one
 * more), and a different code counts at once. By code, not by time alone (ADR 0038, plan 2.1).
 */
/** The codes the camera is asked to read, in expo-camera's names (also the Android scanner's). */
export type ScanType = "qr" | "ean13" | "ean8" | "upc_a" | "code128";

/** The pairing QR code that joins a device to a hub (ADR 0019). */
export const PAIRING_SCAN_TYPES: readonly ScanType[] = ["qr"];

/** The barcodes shops' goods carry (ADR 0038), and receipts' Code 128 (ADR 0042). */
export const GOODS_SCAN_TYPES: readonly ScanType[] = ["ean13", "ean8", "upc_a", "code128"];

export type CameraScanState = { last: { code: string; at: number } | null };

export const CAMERA_SCAN_WINDOW_MS = 1000;

export const NO_CAMERA_SCAN: CameraScanState = { last: null };

export function acceptCameraScan(
  state: CameraScanState,
  raw: string,
  now: number,
  windowMs: number = CAMERA_SCAN_WINDOW_MS,
): { accept: boolean; state: CameraScanState } {
  // iOS reports a UPC-A as its EAN-13 with a leading zero, Android as 12 digits: compare them alike.
  const normalized = normalizeCode(raw);
  const code = normalized.ok ? normalized.code : raw;
  const { last } = state;
  // Sliding: each sighting of the same code pushes the window on, so holding it in view adds once.
  const seen = last !== null && last.code === code && now - last.at < windowMs;
  return { accept: !seen, state: { last: { code, at: now } } };
}

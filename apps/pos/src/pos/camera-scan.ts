import { normalizeCode } from "@openkedai/core";

/** The codes the camera is asked to read, in expo-camera's names (also the Android scanner's). */
export type ScanType = "qr" | "ean13" | "ean8" | "upc_a" | "code128";

/** The pairing QR code that joins a device to a hub (ADR 0019). */
export const PAIRING_SCAN_TYPES: readonly ScanType[] = ["qr"];

/** The barcodes shops' goods carry (ADR 0038), and receipts' Code 128 (ADR 0042). */
export const GOODS_SCAN_TYPES: readonly ScanType[] = ["ean13", "ean8", "upc_a", "code128"];

/**
 * One sighting of a code. `monotonicFrameMs` is when the scanner received the frame, on a
 * monotonic clock in milliseconds (Android's scanner sends it): not wall-clock time, only
 * differences between two of them mean anything. iOS and web have none.
 */
export type CameraSighting = { data: string; monotonicFrameMs?: number };

/**
 * The camera reports a barcode on every frame it is in view. A code counts once while it stays
 * in view; it counts again once it has been out of view for `windowMs` (scanning again adds one
 * more), and a different code counts at once. By code, not by time alone (ADR 0038, plan 2.1).
 * Times are the frame's when the sighting has one, so sightings handled late in a burst (the
 * screen was busy) still count once (ADR 0043); otherwise when the sighting arrived.
 */
export type CameraScanState = {
  last: { code: string; at: number; clock: "frame" | "arrival" } | null;
};

export const CAMERA_SCAN_WINDOW_MS = 1000;

export const NO_CAMERA_SCAN: CameraScanState = { last: null };

export function acceptCameraSighting(
  state: CameraScanState,
  sighting: CameraSighting,
  arrivedAt: number,
  windowMs: number = CAMERA_SCAN_WINDOW_MS,
): { accept: boolean; state: CameraScanState } {
  // iOS reports a UPC-A as its EAN-13 with a leading zero, Android as 12 digits: compare them alike.
  const normalized = normalizeCode(sighting.data);
  const code = normalized.ok ? normalized.code : sighting.data;
  const frame = sighting.monotonicFrameMs;
  const clock = frame === undefined ? "arrival" : "frame";
  const at = frame ?? arrivedAt;
  const { last } = state;
  // Sliding: each sighting of the same code pushes the window on, so holding it in view adds once.
  // The two clocks are never compared: a switch counts as still in view and starts the window anew.
  const seen =
    last !== null && last.code === code && (last.clock !== clock || at - last.at < windowMs);
  return { accept: !seen, state: { last: { code, at, clock } } };
}

/**
 * The scanner was switched on or off. On, a code already counted counts again. Off, the state is
 * kept: sightings already on their way when Stop is tapped arrive after it and must not count.
 */
export function cameraScanSwitched(state: CameraScanState, on: boolean): CameraScanState {
  return on ? NO_CAMERA_SCAN : state;
}

/** A sighting with no frame time, at `now` (ms). */
export function acceptCameraScan(
  state: CameraScanState,
  raw: string,
  now: number,
  windowMs: number = CAMERA_SCAN_WINDOW_MS,
): { accept: boolean; state: CameraScanState } {
  return acceptCameraSighting(state, { data: raw }, now, windowMs);
}

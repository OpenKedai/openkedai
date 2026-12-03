import { MAX_MEASURED_QUANTITY, type MeasureUnit, netQuantity } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import type { WeightProblem } from "./weight";

/**
 * The seam for a scale connected to the till (ADR 0039). No driver exists yet: a driver (serial,
 * Bluetooth or USB, in an Expo module) would implement `ScaleSource`, and the weight sheet shows
 * "Read the scale" only when it is given one. Readings never leave the device.
 */

/** What a scale reports: the gross weight in thousandths of `unit`, and whether it has settled. */
export type ScaleReading = { gross: number; unit: MeasureUnit; stable: boolean };

export interface ScaleSource {
  read(): Promise<ScaleReading>;
}

export type ScaleEntry =
  | { ok: true; quantity: number }
  /** The weight sheet's own problems, or: still moving, or weighing in another unit. */
  | { ok: false; reason: WeightProblem | "unstable" | "otherUnit" };

/**
 * A reading in the product's unit, net of the product's tare when `useTare`; refuses a reading
 * that hasn't settled, one in another unit (a scale in kg for an item sold by the metre), zero
 * and more than 1,000 of the unit.
 */
export function weightFromScale(
  reading: ScaleReading,
  product: Pick<Product, "unit" | "tare">,
  useTare: boolean,
): ScaleEntry {
  if (!reading.stable) return { ok: false, reason: "unstable" };
  if (reading.unit !== product.unit) return { ok: false, reason: "otherUnit" };
  if (!Number.isInteger(reading.gross) || reading.gross < 1) return { ok: false, reason: "zero" };
  if (reading.gross > MAX_MEASURED_QUANTITY) return { ok: false, reason: "tooMuch" };
  if (!useTare || product.tare <= 0) return { ok: true, quantity: reading.gross };
  const net = netQuantity(reading.gross, product.tare);
  return net === null ? { ok: false, reason: "belowTare" } : { ok: true, quantity: net };
}

/** A pretend scale for tests and demos: gives the readings it was made with, one per call. */
export function fakeScale(readings: readonly ScaleReading[]): ScaleSource {
  let next = 0;
  return {
    read: async () => {
      const reading = readings[Math.min(next, readings.length - 1)];
      next += 1;
      if (!reading) throw new Error("The scale gave no reading");
      return reading;
    },
  };
}

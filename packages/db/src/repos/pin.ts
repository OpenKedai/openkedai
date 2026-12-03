import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

/**
 * Iterations for new PINs, stored per staff member so it can be raised later.
 * A 4–8 digit PIN can't be protected by slow hashing (there are at most 10⁸ of
 * them); the hash only keeps PINs from being read straight out of the database.
 * Real protection is the device's own security and the app's lockout after
 * repeated wrong PINs. Kept low so login stays instant on Hermes, which has no JIT.
 */
export const PIN_ITERATIONS = 1_000;

export type PinHash = { pinHash: string; pinSalt: string; pinIterations: number };

/** PINs are 4 to 8 digits. */
export function isValidPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export function hashPin(pin: string, iterations = PIN_ITERATIONS): PinHash {
  if (!isValidPin(pin)) throw new RangeError("A PIN is 4 to 8 digits");
  const salt = randomBytes(16);
  return {
    pinHash: derive(pin, salt, iterations),
    pinSalt: bytesToHex(salt),
    pinIterations: iterations,
  };
}

export function verifyPin(pin: string, stored: PinHash): boolean {
  const candidate = derive(pin, hexToBytes(stored.pinSalt), stored.pinIterations);
  // Compare without exiting early.
  let difference = candidate.length ^ stored.pinHash.length;
  for (let i = 0; i < candidate.length; i++) {
    difference |= candidate.charCodeAt(i) ^ stored.pinHash.charCodeAt(i);
  }
  return difference === 0;
}

function derive(pin: string, salt: Uint8Array, iterations: number): string {
  return bytesToHex(pbkdf2(sha256, utf8ToBytes(pin), salt, { c: iterations, dkLen: 32 }));
}

/**
 * The docs screenshots' clock (scripts/docs-shots.ts). Every screen is shot on the same made-up
 * day, so a re-run gives the same picture: this process, the hub and every browser page agree on
 * "now", and the script moves it (`setNow`) to the moment each scene happens.
 *
 * Only `Date` moves: timers keep real time, so nothing waits longer than it would.
 *
 * The hub loads this file with `node --import` and listens on its IPC channel for
 * `{ docsShotsClock: <epoch ms> }`, answering `{ docsShotsClockSet: true }`; it does nothing in a
 * process started without `DOCS_SHOTS_CLOCK`.
 */

/** The day every screenshot is taken on: a Friday, in Malaysia. */
export const DAY = "2026-11-13";
export const TIME_ZONE = "Asia/Kuala_Lumpur";

/** `HH:MM` (or `HH:MM:SS`) on `DAY`, or on `day`, in Malaysia, as epoch milliseconds. */
export function at(time: string, day = DAY): number {
  const full = time.length === 5 ? `${time}:00` : time;
  return Date.parse(`${day}T${full}+08:00`);
}

const RealDate = Date;
let offset = 0;
/** While set, the clock stands still but for a millisecond each time it is read. */
let ticking: number | undefined;

function now(): number {
  if (ticking !== undefined) return ticking++;
  return RealDate.now() + offset;
}

class ShiftedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(now());
    else super(...(args as [string | number]));
  }

  static override now(): number {
    return now();
  }
}

let installed = false;

/**
 * Makes `Date` in this process read `time` now, and run on from there; or, `ticking`, stand at
 * `time` and move a millisecond each time it's read, so ids made from the time (ULIDs) come out
 * the same on every run.
 */
export function setNow(time: number, options: { ticking?: boolean } = {}): void {
  offset = time - RealDate.now();
  ticking = options.ticking ? time : undefined;
  if (!installed) {
    installed = true;
    globalThis.Date = ShiftedDate as DateConstructor;
  }
}

/**
 * Puts the real `Date` back in this process, keeping the scene's time for `sceneNow`. Playwright
 * works out the times it gives pages against this process's clock, so the browser part of the
 * script runs on the real one.
 */
export function useRealDate(): void {
  ticking = undefined;
  if (installed) {
    installed = false;
    globalThis.Date = RealDate;
  }
}

/** Moves the scene's time without touching this process's `Date`. */
export function setScene(time: number): void {
  offset = time - RealDate.now();
}

/** The scene's time now, for pages and the hub. */
export function sceneNow(): number {
  return RealDate.now() + offset;
}

// In the hub: started by the script with an IPC channel.
if (process.env.DOCS_SHOTS_CLOCK && process.send) {
  setNow(Number(process.env.DOCS_SHOTS_CLOCK));
  process.on("message", (message: { docsShotsClock?: number }) => {
    if (typeof message?.docsShotsClock !== "number") return;
    setNow(message.docsShotsClock);
    process.send?.({ docsShotsClockSet: true });
  });
}

/**
 * Makes `crypto.getRandomValues` in this process repeat the same numbers on every run (a small
 * seeded generator, mulberry32), so the ids the staged devices make, and with them the short order
 * numbers on kitchen tickets, stay the same. Returns a function that puts the real one back.
 * Only for staging a made-up shop on a throwaway hub: never for anything kept.
 */
export function repeatableRandom(seed: number): () => void {
  const real = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % 256;
  };
  const fake = <T extends ArrayBufferView | null>(array: T): T => {
    if (array) {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = next();
    }
    return array;
  };
  globalThis.crypto.getRandomValues = fake as typeof globalThis.crypto.getRandomValues;
  return () => {
    globalThis.crypto.getRandomValues = real;
  };
}

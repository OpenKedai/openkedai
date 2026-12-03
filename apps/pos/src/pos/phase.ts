/**
 * Which part of the app the device is in. Each has its own first screen, and going back never
 * leaves it: setup (or joining a hub) before the device has a shop, the PIN pad while nobody is
 * signed in, the register and everything opened from it while someone is.
 */
export type Phase = "starting" | "setup" | "login" | "register";

export function phaseOf(status: { kind: string }, signedIn: boolean): Phase {
  if (status.kind === "setup") return "setup";
  if (status.kind !== "ready") return "starting";
  return signedIn ? "register" : "login";
}

const FIRST_SCREEN = { setup: "/setup", login: "/login", register: "/register" } as const;

/**
 * Where the screens start over when the phase changes, or null. Starting up isn't a change: the
 * first screen comes from the index route.
 */
export function startOverAt(
  was: Phase,
  now: Phase,
): (typeof FIRST_SCREEN)[keyof typeof FIRST_SCREEN] | null {
  if (was === now || was === "starting" || now === "starting") return null;
  return FIRST_SCREEN[now];
}

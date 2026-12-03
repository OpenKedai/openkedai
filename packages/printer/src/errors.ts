/** What went wrong with a print job, in terms a shop can act on. */
export type PrintProblem =
  | "unreachable"
  | "timeout"
  | "paperOut"
  | "paperJam"
  | "coverOpen"
  | "overheated"
  | "cutter"
  | "notResponding"
  | "noSunmi"
  | "removed"
  | "disabled"
  | "unsupported"
  | "unknown";

/**
 * Patterns over the messages our native drivers and the queue produce, plus the
 * OS errors behind them. First match wins, so printer states come before the
 * connection errors that can mention them.
 */
const PATTERNS: [PrintProblem, RegExp][] = [
  ["paperOut", /out of paper/i],
  ["paperJam", /paper jam/i],
  ["coverOpen", /cover is open/i],
  ["overheated", /overheated/i],
  ["cutter", /cutter/i],
  ["noSunmi", /has no Sunmi printer|only available on Android/i],
  ["notResponding", /not responding|did not print/i],
  [
    "unreachable",
    /can't reach the printer|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|connection refused|no route to host|network is unreachable/i,
  ],
  ["timeout", /didn't respond in time|timed out|timeout|ETIMEDOUT/i],
  ["removed", /printer was removed/i],
  ["disabled", /turned off in Settings/i],
  ["unsupported", /can't use this printer|isn't available in this build/i],
];

/** Sorts a job's stored error into a problem the app can explain; null when there is none. */
export function printProblem(error: string | null): PrintProblem | null {
  if (error === null) return null;
  return PATTERNS.find(([, pattern]) => pattern.test(error))?.[0] ?? "unknown";
}

/**
 * The useful part of an error for storing on a job: Expo wraps native errors in
 * "Call to function '…' has been rejected. → Caused by: …", which only adds noise.
 */
export function cleanPrintError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const cause = message.split(/→\s*Caused by:\s*/).at(-1) ?? message;
  return cause.trim() || "Unknown error";
}

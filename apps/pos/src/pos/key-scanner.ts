/**
 * Keyboard barcode scanners (ADR 0038, M15 Part 3). A USB or Bluetooth scanner in keyboard mode
 * types the code much faster than a person can, then (usually) presses Enter. The platforms only
 * report key presses with their times; this turns them into scans, and leaves everything else as
 * typing.
 *
 * A *burst* is a run of characters, each at most `maxGapMs` after the one before:
 * - The terminator (Enter or Tab) ends a burst. It is a scan when it has at least `minLength`
 *   characters once the prefix and suffix are stripped (both must be there when set), and it
 *   didn't start right after a pause that was too long for a scanner but too short to be a new
 *   start (see `tainted`). Anything else is typed text.
 * - A longer gap, but within `idleMs`, ends the burst as typed text, and the next burst is
 *   *tainted*: a scanner that stalled in the middle of a code. Both halves come out as typed text,
 *   so the whole code lands in the search box instead of half a code being added.
 * - Silence for `idleMs` ends a burst too. Without a terminator setting that is how every scan
 *   ends. With one, a burst of `minLength` or more that never got its terminator is a scan cut
 *   off (dropped); a shorter one is typed text.
 */
export type KeyPress = {
  /** One character, "Enter" or "Tab" (other names are ignored). */
  key: string;
  /** Milliseconds on a monotonic clock. */
  at: number;
  /** A key-up: ignored, as platforms that report both should send only key-downs anyway. */
  up?: boolean;
};

export const TERMINATORS = ["enter", "tab", "none"] as const;
export type Terminator = (typeof TERMINATORS)[number];

export type ScannerSettings = {
  terminator: Terminator;
  /** The longest gap between two keys of one scan. */
  maxGapMs: number;
  /** The shortest code, without prefix and suffix. */
  minLength: number;
  prefix: string;
  suffix: string;
  /** Silence that ends a burst. */
  idleMs: number;
};

/**
 * USB scanners send a key every 1 to 15 ms and Bluetooth ones every 10 to 40 ms; a fast person
 * averages 150 ms or more, and only rolls two keys together under 50 ms. Four characters at most
 * 50 ms apart then a terminator is far beyond typing, and still lets short codes (an EAN-8, a
 * shop's own 4-character codes) through.
 */
export const DEFAULT_SCANNER: ScannerSettings = {
  terminator: "enter",
  maxGapMs: 50,
  minLength: 4,
  prefix: "",
  suffix: "",
  idleMs: 120,
};

export type BurstStats = { keys: number; durationMs: number; largestGapMs: number };

export type ScanOutput =
  | { kind: "scan"; code: string; stats: BurstStats }
  | { kind: "typed"; text: string; stats: BurstStats }
  | { kind: "dropped"; text: string; stats: BurstStats };

export type KeyScannerState = {
  /** The burst so far ("" when none is open). */
  text: string;
  firstAt: number;
  /** The last character or terminator, kept after a burst ends to measure the next gap. */
  lastAt: number | null;
  largestGap: number;
  tainted: boolean;
};

export const EMPTY_KEYS: KeyScannerState = {
  text: "",
  firstAt: 0,
  lastAt: null,
  largestGap: 0,
  tainted: false,
};

/** A key as the scanner logic knows it: a printable character, "Enter", "Tab" or `null`. */
export function normalizeKey(key: string): string | null {
  if (key === "Enter" || key === "\r" || key === "\n") return "Enter";
  if (key === "Tab" || key === "\t") return "Tab";
  if (key.length !== 1) return null;
  const code = key.charCodeAt(0);
  return code < 0x20 || code === 0x7f ? null : key;
}

const statsOf = (s: KeyScannerState): BurstStats => ({
  keys: s.text.length,
  durationMs: (s.lastAt ?? s.firstAt) - s.firstAt,
  largestGapMs: s.largestGap,
});

const typed = (s: KeyScannerState): ScanOutput => ({
  kind: "typed",
  text: s.text,
  stats: statsOf(s),
});

function strip(text: string, { prefix, suffix }: ScannerSettings): string | null {
  if (!text.startsWith(prefix) || !text.endsWith(suffix)) return null;
  if (text.length < prefix.length + suffix.length) return null;
  return text.slice(prefix.length, text.length - suffix.length);
}

/** A burst that ended as a scan would: a scan, or typed text. */
function judge(s: KeyScannerState, settings: ScannerSettings): ScanOutput {
  const code = s.tainted ? null : strip(s.text, settings);
  if (code !== null && code.length >= settings.minLength) {
    return { kind: "scan", code, stats: statsOf(s) };
  }
  return typed(s);
}

const closed = (s: KeyScannerState, lastAt = s.lastAt): KeyScannerState => ({
  ...EMPTY_KEYS,
  lastAt,
});

/** Lets time pass: ends a burst after `idleMs` of silence. Run it while a burst is open. */
export function tick(
  state: KeyScannerState,
  now: number,
  settings: ScannerSettings,
): { state: KeyScannerState; out: ScanOutput[] } {
  if (state.text === "" || state.lastAt === null || now - state.lastAt <= settings.idleMs) {
    return { state, out: [] };
  }
  let out: ScanOutput;
  if (settings.terminator === "none") out = judge(state, settings);
  else if (!state.tainted && state.text.length >= settings.minLength) {
    out = { kind: "dropped", text: state.text, stats: statsOf(state) };
  } else out = typed(state);
  return { state: closed(state), out: [out] };
}

/**
 * One key press. `consume` says the key belongs to a scan for certain (a character that carried
 * on a burst, or the terminator of a scan), so the platform may keep it from the screen: a scan's
 * Enter must not press a focused button.
 */
export function feedKey(
  state: KeyScannerState,
  press: KeyPress,
  settings: ScannerSettings,
): { state: KeyScannerState; out: ScanOutput[]; consume: boolean } {
  const key = press.up ? null : normalizeKey(press.key);
  if (key === null) return { state, out: [], consume: false };

  const idle = tick(state, press.at, settings);
  const out = [...idle.out];
  let s = idle.state;
  const gap = s.lastAt === null ? Number.POSITIVE_INFINITY : press.at - s.lastAt;
  const continuing = s.text !== "" && gap <= settings.maxGapMs;
  let taintNext = false;
  if (s.text !== "" && !continuing) {
    // Too slow for a scanner, too quick to be a fresh start.
    if (settings.terminator === "none") out.push(judge(s, settings));
    else {
      out.push(typed(s));
      taintNext = true;
    }
    s = closed(s);
  }

  const terminator =
    (key === "Enter" && settings.terminator === "enter") ||
    (key === "Tab" && settings.terminator === "tab");
  if (terminator) {
    if (s.text === "") return { state: closed(s, press.at), out, consume: false };
    const result = judge(s, settings);
    return { state: closed(s, press.at), out: [...out, result], consume: result.kind === "scan" };
  }
  // Enter or Tab that isn't this scanner's terminator: left to the screen.
  if (key === "Enter" || key === "Tab") return { state: s, out, consume: false };

  const next: KeyScannerState =
    s.text === ""
      ? { text: key, firstAt: press.at, lastAt: press.at, largestGap: 0, tainted: taintNext }
      : { ...s, text: s.text + key, lastAt: press.at, largestGap: Math.max(s.largestGap, gap) };
  return { state: next, out, consume: continuing };
}

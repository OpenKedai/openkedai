import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCANNER,
  EMPTY_KEYS,
  feedKey,
  type KeyPress,
  type KeyScannerState,
  normalizeKey,
  type ScannerSettings,
  type ScanOutput,
  tick,
} from "./key-scanner";

/** Key presses for `text`, `gapMs` apart from `start`; "\n" is Enter and "\t" is Tab. */
function presses(text: string, gapMs: number, start = 1000): KeyPress[] {
  return [...text].map((ch, i) => ({
    key: ch === "\n" ? "Enter" : ch === "\t" ? "Tab" : ch,
    at: start + i * gapMs,
  }));
}

/** Feeds every press, then lets the clock run on to `until` (ticks every 50 ms, like the app). */
function run(
  keys: KeyPress[],
  settings: ScannerSettings = DEFAULT_SCANNER,
  until?: number,
): { out: ScanOutput[]; consumed: boolean[]; state: KeyScannerState } {
  let state = EMPTY_KEYS;
  const out: ScanOutput[] = [];
  const consumed: boolean[] = [];
  for (const press of keys) {
    const fed = feedKey(state, press, settings);
    state = fed.state;
    out.push(...fed.out);
    consumed.push(fed.consume);
  }
  const last = keys.at(-1)?.at ?? 0;
  for (let now = last + 50; until !== undefined && now <= until; now += 50) {
    const ticked = tick(state, now, settings);
    state = ticked.state;
    out.push(...ticked.out);
  }
  return { out, consumed, state };
}

const kinds = (out: ScanOutput[]) =>
  out.map((o) => (o.kind === "scan" ? `scan:${o.code}` : `${o.kind}:${o.text}`));

describe("telling a keyboard scanner from typing", () => {
  it("reads a clean EAN-13 scan: 13 digits 8 ms apart and Enter", () => {
    const { out, consumed } = run(presses("4006381333931\n", 8), DEFAULT_SCANNER, 3000);
    expect(kinds(out)).toEqual(["scan:4006381333931"]);
    expect(out[0]?.stats).toEqual({ keys: 13, durationMs: 96, largestGapMs: 8 });
    // The first key can't be known yet; every key after it, and the Enter, belong to the scan.
    expect(consumed).toEqual([false, ...Array(13).fill(true)]);
  });

  it("leaves a person typing 'milo' at 150 ms apart as typed text, and Enter does nothing", () => {
    const { out, consumed } = run(presses("milo\n", 150), DEFAULT_SCANNER, 3000);
    expect(kinds(out)).toEqual(["typed:m", "typed:i", "typed:l", "typed:o"]);
    expect(consumed.every((c) => !c)).toBe(true);
  });

  it("leaves a quicker typist (100 ms) as typed text too", () => {
    const { out } = run(presses("4006381333931\n", 100), DEFAULT_SCANNER, 5000);
    expect(out.every((o) => o.kind === "typed")).toBe(true);
    expect(out.map((o) => (o.kind === "typed" ? o.text : "")).join("")).toBe("4006381333931");
  });

  it("treats a burst with one 60 ms hiccup as typed, unless the gap allowed is raised", () => {
    const keys = [...presses("400638", 8), ...presses("1333931\n", 8, 1000 + 5 * 8 + 60)];
    // Both halves come out as typed, so the whole code lands in the search and nothing is added.
    expect(kinds(run(keys, DEFAULT_SCANNER, 3000).out)).toEqual(["typed:400638", "typed:1333931"]);
    const patient = { ...DEFAULT_SCANNER, maxGapMs: 80, idleMs: 150 };
    expect(kinds(run(keys, patient, 3000).out)).toEqual(["scan:4006381333931"]);
  });

  it("strips the scanner's prefix and suffix, and wants both when they are set", () => {
    const settings = { ...DEFAULT_SCANNER, prefix: "]E0", suffix: "#" };
    expect(kinds(run(presses("]E04006381333931#\n", 5), settings).out)).toEqual([
      "scan:4006381333931",
    ]);
    // Without its prefix the burst isn't this scanner's: it stays typed.
    expect(kinds(run(presses("4006381333931#\n", 5), settings).out)).toEqual([
      "typed:4006381333931#",
    ]);
  });

  it("ends scans with Tab when the scanner sends Tab", () => {
    const settings = { ...DEFAULT_SCANNER, terminator: "tab" as const };
    expect(kinds(run(presses("9556001234568\t", 6), settings).out)).toEqual(["scan:9556001234568"]);
    // Enter isn't this scanner's terminator: the burst never ends and is dropped as cut off.
    expect(kinds(run(presses("9556001234568\n", 6), settings, 3000).out)).toEqual([
      "dropped:9556001234568",
    ]);
  });

  it("ends scans after a pause when the scanner sends no terminator", () => {
    const settings = { ...DEFAULT_SCANNER, terminator: "none" as const };
    const { out } = run(presses("9556001234568", 6), settings, 2000);
    expect(kinds(out)).toEqual(["scan:9556001234568"]);
    // A person's keys are still typed.
    expect(kinds(run(presses("milo", 150), settings, 3000).out)).toEqual([
      "typed:m",
      "typed:i",
      "typed:l",
      "typed:o",
    ]);
  });

  it("reads two scans back to back", () => {
    const keys = [
      ...presses("4006381333931\n", 7),
      ...presses("9556001234568\n", 7, 1000 + 14 * 7),
    ];
    expect(kinds(run(keys, DEFAULT_SCANNER, 3000).out)).toEqual([
      "scan:4006381333931",
      "scan:9556001234568",
    ]);
  });

  it("drops a scan cut off before its Enter, and reads the next one", () => {
    const keys = [...presses("40063", 8), ...presses("9556001234568\n", 8, 2000)];
    expect(kinds(run(keys, DEFAULT_SCANNER, 4000).out)).toEqual([
      "dropped:40063",
      "scan:9556001234568",
    ]);
  });

  it("drops a half scan once the time-out passes, without waiting for another key", () => {
    const { state, out } = run(presses("40063", 8), DEFAULT_SCANNER);
    expect(out).toEqual([]);
    expect(tick(state, 1032 + 100, DEFAULT_SCANNER).out).toEqual([]);
    expect(kinds(tick(state, 1032 + 121, DEFAULT_SCANNER).out)).toEqual(["dropped:40063"]);
  });

  it("reads Code 128 with letters, Shift and all", () => {
    const keys: KeyPress[] = [];
    let at = 1000;
    for (const ch of "AB-12cd/x\n") {
      if (ch >= "A" && ch <= "Z") keys.push({ key: "Shift", at: at++ });
      keys.push({ key: ch === "\n" ? "Enter" : ch, at });
      keys.push({ key: ch === "\n" ? "Enter" : ch, at: at + 1, up: true });
      at += 6;
    }
    expect(kinds(run(keys, DEFAULT_SCANNER).out)).toEqual(["scan:AB-12cd/x"]);
  });

  it("keeps short fast bursts and a lone Enter as typing", () => {
    expect(kinds(run(presses("ok\n", 10)).out)).toEqual(["typed:ok"]);
    const lone = run([{ key: "Enter", at: 1000 }]);
    expect(lone.out).toEqual([]);
    expect(lone.consumed).toEqual([false]);
  });
});

describe("reading keys", () => {
  it("takes characters, Enter and Tab, whichever way the platform names them", () => {
    expect(normalizeKey("7")).toBe("7");
    expect(normalizeKey("A")).toBe("A");
    expect(normalizeKey(" ")).toBe(" ");
    expect(normalizeKey("Enter")).toBe("Enter");
    expect(normalizeKey("\r")).toBe("Enter");
    expect(normalizeKey("\n")).toBe("Enter");
    expect(normalizeKey("Tab")).toBe("Tab");
    expect(normalizeKey("\t")).toBe("Tab");
  });

  it("ignores modifiers, keys without a character and control characters", () => {
    for (const key of [
      "Shift",
      "Control",
      "Unidentified",
      "Dead",
      "ArrowUp",
      "",
      "\u0000",
      "\u007f",
    ]) {
      expect(normalizeKey(key)).toBeNull();
    }
  });
});

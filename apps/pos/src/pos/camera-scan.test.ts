import { describe, expect, it } from "vitest";
import { acceptCameraScan, type CameraScanState, NO_CAMERA_SCAN } from "./camera-scan";

/** Feeds sightings `[code, ms]` in order and returns the codes accepted. */
function run(sightings: [string, number][], windowMs?: number): string[] {
  let state: CameraScanState = NO_CAMERA_SCAN;
  const accepted: string[] = [];
  for (const [code, at] of sightings) {
    const result = acceptCameraScan(state, code, at, windowMs);
    state = result.state;
    if (result.accept) accepted.push(code);
  }
  return accepted;
}

describe("camera scans", () => {
  it("counts a code held in view once, however long it stays", () => {
    const frames: [string, number][] = Array.from({ length: 90 }, (_, i) => [
      "9556001234567",
      i * 33,
    ]);
    expect(run(frames)).toEqual(["9556001234567"]);
  });

  it("counts the same code again once it was out of view for the window", () => {
    expect(
      run([
        ["9556001234567", 0],
        ["9556001234567", 500],
        ["9556001234567", 1600],
      ]),
    ).toEqual(["9556001234567", "9556001234567"]);
  });

  it("counts a different code at once, and the first again after it", () => {
    expect(
      run([
        ["9556001234567", 0],
        ["0400000000015", 100],
        ["9556001234567", 200],
      ]),
    ).toEqual(["9556001234567", "0400000000015", "9556001234567"]);
  });

  it("treats a UPC-A and its EAN-13 as one code (iOS and Android report them differently)", () => {
    expect(
      run([
        ["036000291452", 0],
        ["0036000291452", 50],
      ]),
    ).toEqual(["036000291452"]);
  });

  it("takes a window of its own", () => {
    expect(
      run(
        [
          ["ABC-1", 0],
          ["ABC-1", 300],
        ],
        200,
      ),
    ).toEqual(["ABC-1", "ABC-1"]);
  });
});

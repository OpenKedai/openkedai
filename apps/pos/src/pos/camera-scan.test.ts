import { describe, expect, it } from "vitest";
import {
  acceptCameraScan,
  acceptCameraSighting,
  type CameraScanState,
  type CameraSighting,
  cameraScanSwitched,
  NO_CAMERA_SCAN,
} from "./camera-scan";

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

/** Feeds sightings that arrive at `arrivedAt` ms and returns the codes accepted. */
function runSightings(sightings: [CameraSighting, number][]): string[] {
  let state: CameraScanState = NO_CAMERA_SCAN;
  const accepted: string[] = [];
  for (const [sighting, arrivedAt] of sightings) {
    const result = acceptCameraSighting(state, sighting, arrivedAt);
    state = result.state;
    if (result.accept) accepted.push(sighting.data);
  }
  return accepted;
}

describe("camera sightings with the frame's time (Android)", () => {
  const CODE = "9556001234567";

  it("counts once when frames 200 ms apart arrive late in a burst", () => {
    // The screen's JavaScript was busy for 2.5 s: eleven frames' sightings arrive together.
    const sightings: [CameraSighting, number][] = [[{ data: CODE, monotonicFrameMs: 50_000 }, 0]];
    for (let i = 1; i <= 10; i++) {
      sightings.push([{ data: CODE, monotonicFrameMs: 50_000 + i * 200 }, 2_500 + i]);
    }
    expect(runSightings(sightings)).toEqual([CODE]);
  });

  it("counts again when the frames show the code was out of view for the window", () => {
    expect(
      runSightings([
        [{ data: CODE, monotonicFrameMs: 10_000 }, 0],
        [{ data: CODE, monotonicFrameMs: 11_200 }, 100],
      ]),
    ).toEqual([CODE, CODE]);
  });

  it("uses the arrival time when there is no frame time (iOS, web)", () => {
    expect(
      runSightings([
        [{ data: CODE }, 0],
        [{ data: CODE }, 500],
        [{ data: CODE }, 1_600],
      ]),
    ).toEqual([CODE, CODE]);
  });

  it("never compares a frame time with an arrival time", () => {
    // Monotonic frame times and wall-clock arrivals are far apart; a switch must not count twice.
    expect(
      runSightings([
        [{ data: CODE, monotonicFrameMs: 5_000 }, 1_700_000_000_000],
        [{ data: CODE }, 1_700_000_000_100],
        [{ data: CODE, monotonicFrameMs: 5_200 }, 1_700_000_000_200],
      ]),
    ).toEqual([CODE]);
  });

  it("doesn't count sightings that arrive after the scanner is switched off", () => {
    // Stop is tapped while the code is still in view; sightings already on their way arrive after.
    let state = acceptCameraSighting(
      NO_CAMERA_SCAN,
      { data: CODE, monotonicFrameMs: 9_000 },
      0,
    ).state;
    state = cameraScanSwitched(state, false);
    const late = acceptCameraSighting(state, { data: CODE, monotonicFrameMs: 9_130 }, 300);
    expect(late.accept).toBe(false);
  });

  it("counts the code again when the scanner is switched back on", () => {
    let state = acceptCameraSighting(
      NO_CAMERA_SCAN,
      { data: CODE, monotonicFrameMs: 9_000 },
      0,
    ).state;
    state = cameraScanSwitched(cameraScanSwitched(state, false), true);
    expect(acceptCameraSighting(state, { data: CODE, monotonicFrameMs: 9_400 }, 400).accept).toBe(
      true,
    );
  });
});

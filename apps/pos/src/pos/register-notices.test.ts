import { describe, expect, it } from "vitest";
import { type RegisterNoticeInput, registerNotices } from "./register-notices";

const calm: RegisterNoticeInput = {
  sync: { state: "idle" },
  printerProblem: false,
  qrWaiting: 0,
  clockInNeeded: false,
  needsShift: false,
};

describe("the register's status strip", () => {
  it("says nothing when all is well, or without a hub", () => {
    expect(registerNotices(calm)).toEqual([]);
    expect(registerNotices({ ...calm, sync: null, qrWaiting: null })).toEqual([]);
  });

  it("names why the hub stopped", () => {
    const hub = (sync: RegisterNoticeInput["sync"]) => registerNotices({ ...calm, sync });
    expect(hub({ state: "offline" })).toEqual([{ kind: "hub", problem: "offline" }]);
    expect(hub({ state: "error", stoppedBy: "unauthorized" })).toEqual([
      { kind: "hub", problem: "removed" },
    ]);
    expect(hub({ state: "error", stoppedBy: "version" })).toEqual([
      { kind: "hub", problem: "update" },
    ]);
    expect(hub({ state: "error" })).toEqual([{ kind: "hub", problem: "offline" }]);
    expect(hub({ state: "syncing" })).toEqual([]);
  });

  it("lists everything at once, problems first", () => {
    expect(
      registerNotices({
        sync: { state: "offline" },
        printerProblem: true,
        qrWaiting: 2,
        clockInNeeded: true,
        needsShift: true,
      }).map((notice) => notice.kind),
    ).toEqual(["hub", "printer", "qr", "clock-in", "open-shift"]);
  });

  it("counts waiting QR orders", () => {
    expect(registerNotices({ ...calm, qrWaiting: 3 })).toEqual([{ kind: "qr", count: 3 }]);
  });
});

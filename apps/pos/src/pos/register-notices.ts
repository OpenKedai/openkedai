import type { SyncStatus } from "@openkedai/sync";

/** What the register's status strip says, worked out from the device's state (no wording). */
export type RegisterNotice =
  | { kind: "hub"; problem: "removed" | "update" | "offline" }
  | { kind: "printer" }
  | { kind: "qr"; count: number }
  | { kind: "clock-in" }
  | { kind: "open-shift" };

export type RegisterNoticeInput = {
  sync: Pick<SyncStatus, "state" | "stoppedBy"> | null;
  /** A recent print job failed. */
  printerProblem: boolean;
  /** QR orders waiting to be confirmed, when the hub offers QR orders. */
  qrWaiting: number | null;
  /** This device needs staff clocked in to sell, and the signed-in one isn't. */
  clockInNeeded: boolean;
  /** No shift is open and this device needs one to take payments. */
  needsShift: boolean;
};

/**
 * The register's warnings, in the order the strip shows them: the hub, the printer, waiting QR
 * orders, then what needs doing before selling (clock in) or paying (open a shift).
 */
export function registerNotices(input: RegisterNoticeInput): RegisterNotice[] {
  const notices: RegisterNotice[] = [];
  const { sync } = input;
  if (sync && (sync.state === "offline" || sync.state === "error")) {
    notices.push({
      kind: "hub",
      problem:
        sync.stoppedBy === "unauthorized"
          ? "removed"
          : sync.stoppedBy === "version"
            ? "update"
            : "offline",
    });
  }
  if (input.printerProblem) notices.push({ kind: "printer" });
  if (input.qrWaiting !== null && input.qrWaiting > 0) {
    notices.push({ kind: "qr", count: input.qrWaiting });
  }
  if (input.clockInNeeded) notices.push({ kind: "clock-in" });
  if (input.needsShift) notices.push({ kind: "open-shift" });
  return notices;
}

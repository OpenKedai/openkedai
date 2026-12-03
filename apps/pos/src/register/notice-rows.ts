import type { Translate } from "@openkedai/i18n";
import type { useRouter } from "expo-router";
import type { RegisterNotice } from "../pos/register-notices";
import type { StatusNotice } from "./StatusStrip";

type Router = ReturnType<typeof useRouter>;

const HUB_TEXT = {
  removed: "hub.removedBadge",
  update: "hub.updateBadge",
  offline: "hub.status.offline",
} as const;

type Deps = { t: Translate; router: Router; onClockIn: () => void };

/** The strip's rows for the register's notices: their words, and where each one leads. */
export function noticeRows(notices: RegisterNotice[], deps: Deps): StatusNotice[] {
  return notices.map((notice) => noticeRow(notice, deps));
}

function noticeRow(notice: RegisterNotice, { t, router, onClockIn }: Deps): StatusNotice {
  switch (notice.kind) {
    case "hub":
      return {
        key: "hub",
        tone: notice.problem === "offline" ? "info" : "problem",
        text: t(HUB_TEXT[notice.problem]),
        onPress: () => router.push("/settings?section=hub"),
        testID: "hub-offline",
      };
    case "printer":
      return {
        key: "printer",
        tone: "problem",
        text: t("register.printerProblem"),
        onPress: () => router.push("/settings?section=printers"),
        testID: "printer-problem",
      };
    case "qr":
      return {
        key: "qr",
        tone: "warning",
        text: t("qr.waiting", { count: notice.count }),
        onPress: () => router.push("/guest"),
        testID: "qr-waiting",
      };
    case "clock-in":
      return {
        key: "clock",
        tone: "warning",
        text: t("attendance.required"),
        action: { label: t("attendance.clockIn"), onPress: onClockIn, testID: "clock-in-bar" },
      };
    case "open-shift":
      return {
        key: "shift",
        tone: "warning",
        text: t("shift.required"),
        action: {
          label: t("register.openShift"),
          onPress: () => router.push("/shift"),
          testID: "strip-open-shift",
        },
      };
  }
}

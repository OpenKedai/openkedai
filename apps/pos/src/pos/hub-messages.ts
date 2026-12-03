import type { Translate } from "@openkedai/i18n";
import { HubSetupError } from "./hub";

/** A hub setup error in words for people. `claim` uses the setup code's message for a wrong code. */
export function hubErrorMessage(t: Translate, error: unknown, action: "join" | "claim"): string {
  if (!(error instanceof HubSetupError)) {
    return t("common.error", { message: error instanceof Error ? error.message : String(error) });
  }
  switch (error.reason) {
    case "address":
      return t("hub.error.address");
    case "code":
      return t(action === "claim" ? "hub.error.setupCode" : "hub.error.code");
    case "hasSales":
      return t("hub.error.hasSales");
    case "unreachable":
      return t("hub.error.unreachable");
    case "updateApp":
      return t("hub.error.updateApp");
    case "updateHub":
      return t("hub.error.updateHub");
    case "version":
      return t("hub.error.version");
    case "refused":
      return t("hub.error.refused", { message: error.message });
    case "notThisHub":
      return t("hub.error.notThisHub");
  }
}

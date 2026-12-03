import { createTranslator } from "@openkedai/i18n";
import { describe, expect, it } from "vitest";
import { HubSetupError } from "./hub";
import { hubErrorMessage } from "./hub-messages";

const t = createTranslator("en");

describe("hubErrorMessage", () => {
  it("explains each problem in words", () => {
    const message = (reason: HubSetupError["reason"], action: "join" | "claim" = "join") =>
      hubErrorMessage(t, new HubSetupError(reason, "Already here"), action);
    expect(message("code")).toMatch(/expired/);
    expect(message("code", "claim")).toMatch(/hub's log/);
    expect(message("address")).toMatch(/address/);
    expect(message("hasSales")).toMatch(/sales of its own/);
    expect(message("unreachable")).toMatch(/same network/);
    expect(message("version")).toMatch(/Update/);
    expect(message("refused")).toBe("The hub said no: Already here");
    expect(hubErrorMessage(t, new Error("boom"), "join")).toBe("Something went wrong: boom");
    expect(hubErrorMessage(t, "boom", "join")).toBe("Something went wrong: boom");
  });
});

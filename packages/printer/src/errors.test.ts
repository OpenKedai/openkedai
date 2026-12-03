import { describe, expect, it } from "vitest";
import { cleanPrintError, printProblem } from "./errors";

describe("cleanPrintError", () => {
  it("drops the Expo wrapper around a native error", () => {
    const android =
      "Call to function 'OpenKedaiPrinter.sendTcp' has been rejected.\n→ Caused by: Can't reach the printer at 10.0.2.2:9100: failed to connect to /10.0.2.2 (port 9100) from /10.0.2.16 (port 41532) after 3000ms: isConnected failed: ECONNREFUSED (Connection refused)";
    expect(cleanPrintError(new Error(android))).toBe(
      "Can't reach the printer at 10.0.2.2:9100: failed to connect to /10.0.2.2 (port 9100) from /10.0.2.16 (port 41532) after 3000ms: isConnected failed: ECONNREFUSED (Connection refused)",
    );
    expect(cleanPrintError("The printer didn't respond in time")).toBe(
      "The printer didn't respond in time",
    );
    expect(cleanPrintError(new Error("  "))).toBe("Unknown error");
  });
});

describe("printProblem", () => {
  it.each([
    [
      "Can't reach the printer: The operation couldn't be completed. (Network.NWError error 61 - Connection refused)",
      "unreachable",
    ],
    ["Can't reach the printer at 10.0.2.2:9100: … ECONNREFUSED", "unreachable"],
    ["isConnected failed: EHOSTUNREACH (No route to host)", "unreachable"],
    ["The printer didn't respond in time", "timeout"],
    ["Printing failed: The operation timed out", "timeout"],
    ["connect ETIMEDOUT 192.168.1.51:9100", "timeout"],
    ["The Sunmi printer is out of paper", "paperOut"],
    ["The Sunmi printer has a paper jam", "paperJam"],
    ["The Sunmi printer cover is open", "coverOpen"],
    ["The Sunmi printer is overheated", "overheated"],
    ["The Sunmi printer's cutter is stuck", "cutter"],
    ["The Sunmi printer is not responding", "notResponding"],
    ["The Sunmi printer did not print", "notResponding"],
    ["This device has no Sunmi printer", "noSunmi"],
    ["Sunmi printers are only available on Android", "noSunmi"],
    ["The printer was removed", "removed"],
    ["The printer is turned off in Settings", "disabled"],
    ["This device can't use this printer", "unsupported"],
    ["Printing isn't available in this build", "unsupported"],
    ["Sunmi printer error 3: something odd", "unknown"],
  ])("%s → %s", (message, kind) => {
    expect(printProblem(message)).toBe(kind);
  });

  it("has no problem without an error", () => {
    expect(printProblem(null)).toBeNull();
  });
});

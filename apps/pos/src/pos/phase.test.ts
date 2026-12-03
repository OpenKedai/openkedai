import { describe, expect, it } from "vitest";
import { phaseOf, startOverAt } from "./phase";

describe("phases of the app", () => {
  it("follows the device's state and who is signed in", () => {
    expect(phaseOf({ kind: "loading" }, false)).toBe("starting");
    expect(phaseOf({ kind: "error" }, false)).toBe("starting");
    expect(phaseOf({ kind: "setup" }, false)).toBe("setup");
    expect(phaseOf({ kind: "ready" }, false)).toBe("login");
    expect(phaseOf({ kind: "ready" }, true)).toBe("register");
  });

  it("starts the screens over at the new phase's first screen", () => {
    // Set up, or joined a hub: setup and joining are gone from the history.
    expect(startOverAt("setup", "login")).toBe("/login");
    // Signed in: the PIN pad is gone.
    expect(startOverAt("login", "register")).toBe("/register");
    // Locked from anywhere: everything opened since signing in is gone.
    expect(startOverAt("register", "login")).toBe("/login");
  });

  it("leaves the screens alone when nothing changed, and at start-up", () => {
    expect(startOverAt("register", "register")).toBeNull();
    expect(startOverAt("starting", "login")).toBeNull();
    expect(startOverAt("starting", "setup")).toBeNull();
    expect(startOverAt("login", "starting")).toBeNull();
  });
});

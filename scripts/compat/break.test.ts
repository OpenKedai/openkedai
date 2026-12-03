import { describe, expect, it } from "vitest";
import { expectedBreak, isVersionRefusal } from "./break";

describe("whether two releases break with each other (ADR 0038)", () => {
  it("is a break when this hub no longer serves the previous release's version", () => {
    // rc.2 (API 1 only) and the retail release (API 2 only).
    expect(
      expectedBreak({ apiVersion: 1, minApiVersion: 1 }, { apiVersion: 2, minApiVersion: 2 }),
    ).toBe("break");
    // An older hub that doesn't give its minimum serves its own version only.
    expect(expectedBreak({ apiVersion: 1 }, { apiVersion: 2, minApiVersion: 2 })).toBe("break");
  });

  it("is no break when each serves the other's version", () => {
    expect(
      expectedBreak({ apiVersion: 2, minApiVersion: 2 }, { apiVersion: 2, minApiVersion: 2 }),
    ).toBe("none");
    // A bump that keeps serving the previous version (ADR 0035) runs the full scenario.
    expect(
      expectedBreak({ apiVersion: 2, minApiVersion: 2 }, { apiVersion: 3, minApiVersion: 2 }),
    ).toBe("none");
  });
});

describe("telling the expected refusal from another failure", () => {
  it("takes only the version message naming the side to update", () => {
    const app = "This hub no longer works with this version of the app. Update the app.";
    const hub = "Sync failed: This app is newer than the hub. Update the hub.";
    expect(isVersionRefusal(app, "app")).toBe(true);
    expect(isVersionRefusal(hub, "hub")).toBe(true);
    expect(isVersionRefusal(app, "hub")).toBe(false);
    expect(isVersionRefusal("The setup code is wrong.", "app")).toBe(false);
    expect(isVersionRefusal("The devices' process exited (code 1)", "hub")).toBe(false);
    expect(isVersionRefusal("No answer to first within 60 s", "app")).toBe(false);
  });
});

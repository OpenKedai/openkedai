import { describe, expect, it } from "vitest";
import { dateTime, day } from "./format";

describe("dates", () => {
  it("writes a day as day/month/year", () => {
    expect(day("2026-10-27")).toBe("27/10/2026");
  });

  it("writes a time as recorded, without converting it", () => {
    expect(dateTime("2026-10-27T23:05:09+08:00")).toBe("27/10/2026 23:05");
  });
});

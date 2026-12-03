import { describe, expect, it } from "vitest";
import { serviceChargeRateFor } from "./service-charge";

describe("serviceChargeRateFor", () => {
  const settings = { rateBasisPoints: 1000, channels: ["dine_in" as const] };

  it("applies to configured channels only", () => {
    expect(serviceChargeRateFor("dine_in", settings)).toBe(1000);
    expect(serviceChargeRateFor("takeaway", settings)).toBe(0);
    expect(serviceChargeRateFor("delivery", settings)).toBe(0);
    expect(serviceChargeRateFor("retail", settings)).toBe(0);
    expect(serviceChargeRateFor("retail", { ...settings, channels: ["retail"] })).toBe(1000);
  });
});

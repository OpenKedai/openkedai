import { describe, expect, it } from "vitest";
import { quantityText } from "./quantity";

describe("quantityText", () => {
  it("writes whole quantities as they are", () => {
    expect(quantityText({ quantity: 1 })).toBe("1");
    expect(quantityText({ quantity: 12 })).toBe("12");
  });

  it("writes a weighed quantity with its unit and three decimals, as the receipt does", () => {
    expect(quantityText({ quantity: 0.345, unit: "kg" })).toBe("0.345 kg");
    expect(quantityText({ quantity: 0.85, unit: "kg" })).toBe("0.850 kg");
    expect(quantityText({ quantity: 1.5, unit: "l" })).toBe("1.500 l");
    expect(quantityText({ quantity: 2, unit: "m" })).toBe("2.000 m");
    expect(quantityText({ quantity: 1000, unit: "kg" })).toBe("1000.000 kg");
  });

  it("keeps at most three decimals", () => {
    expect(quantityText({ quantity: 0.1 + 0.2, unit: "kg" })).toBe("0.300 kg");
    expect(quantityText({ quantity: 1.23456 })).toBe("1.235");
  });
});

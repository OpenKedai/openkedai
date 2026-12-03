import { describe, expect, it } from "vitest";
import { sen } from "../money";
import { suggestCashTendered } from "./suggest";

describe("suggestCashTendered", () => {
  it("offers the exact amount, then the next round notes", () => {
    expect(suggestCashTendered(sen(1870))).toEqual([1870, 2000, 5000, 10000]);
    expect(suggestCashTendered(sen(1680))).toEqual([1680, 2000, 5000, 10000]);
    expect(suggestCashTendered(sen(320))).toEqual([320, 500, 1000, 2000, 5000]);
  });

  it("does not repeat the exact amount when it is already round", () => {
    expect(suggestCashTendered(sen(2000))).toEqual([2000, 5000, 10000]);
    expect(suggestCashTendered(sen(15000))).toEqual([15000, 16000, 20000]);
  });
});

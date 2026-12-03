import { describe, expect, it } from "vitest";
import { sen } from "../money";
import { balanceDue, cashDue, changeFor } from "./cash";

const FIVE_SEN = { increment: 5 };

describe("cashDue", () => {
  it("records the rounding adjustment separately", () => {
    expect(cashDue(sen(1868), FIVE_SEN)).toEqual({ remainder: 1868, due: 1870, rounding: 2 });
    expect(cashDue(sen(437), FIVE_SEN)).toEqual({ remainder: 437, due: 435, rounding: -2 });
  });

  it("does nothing when the increment is 1", () => {
    expect(cashDue(sen(1868), { increment: 1 })).toEqual({
      remainder: 1868,
      due: 1868,
      rounding: 0,
    });
  });
});

describe("balanceDue", () => {
  it("subtracts payments and includes their rounding", () => {
    expect(balanceDue(sen(1868), [{ amount: sen(1000) }])).toBe(868);
    expect(
      balanceDue(sen(1868), [{ amount: sen(1000) }, { amount: sen(870), rounding: sen(2) }]),
    ).toBe(0);
  });
});

describe("changeFor", () => {
  it("returns the change for cash tendered", () => {
    expect(changeFor(sen(2000), sen(1870))).toBe(130);
    expect(changeFor(sen(1870), sen(1870))).toBe(0);
  });

  it("refuses when not enough cash is tendered", () => {
    expect(() => changeFor(sen(1000), sen(1870))).toThrow(RangeError);
  });
});

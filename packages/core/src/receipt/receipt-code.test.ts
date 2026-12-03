import { describe, expect, it } from "vitest";
import {
  parseReceiptCode,
  parseReceiptQuery,
  receiptCodeFor,
  receiptNumberEnding,
} from "./receipt-code";

const at = "2026-12-02T14:03:11.000+08:00";

describe("receiptCodeFor", () => {
  it("codes ADR 0042's example", () => {
    expect(receiptCodeFor("KL1-T2-0042/2", at)).toBe("R100226120200042020");
  });

  it("codes a whole order with part 00, and reads the number from its end", () => {
    const code = receiptCodeFor("KL-1-A-T12-0042", at);
    expect(code?.slice(0, 18)).toBe("R10122612020004200");
    expect(receiptCodeFor("T999-99999", at)).toBeNull(); // no dash before the T
    expect(receiptCodeFor("X-T999-99999/99", at)).toMatch(/^R1999261202999999{2}\d$/);
  });

  it("uses the date the time carries, not UTC's", () => {
    expect(receiptCodeFor("K-T1-0001", "2026-12-31T23:59:00.000+08:00")?.slice(5, 11)).toBe(
      "261231",
    );
  });

  it("gives no code for what it can't hold", () => {
    expect(receiptCodeFor("K-T0-0001", at)).toBeNull();
    expect(receiptCodeFor("K-T1000-0001", at)).toBeNull();
    expect(receiptCodeFor("K-T1-100000", at)).toBeNull();
    expect(receiptCodeFor("K-T1-0001/100", at)).toBeNull();
    expect(receiptCodeFor("K-T1-0001/0", at)).toBeNull();
    expect(receiptCodeFor("K-P1-0001", at)).toBeNull();
    expect(receiptCodeFor("K-T1-0001", "02/12/2026")).toBeNull();
    expect(receiptCodeFor("K-T1-0001", "1999-12-02T10:00:00+08:00")).toBeNull();
  });
});

describe("parseReceiptCode", () => {
  it("reads a code in either case, spaces dropped", () => {
    const expected = { deviceNumber: 2, date: "2026-12-02", count: 42, part: 2 };
    expect(parseReceiptCode("R100226120200042020")).toEqual(expected);
    expect(parseReceiptCode(" r1002 2612 0200042020 ")).toEqual(expected);
    expect(parseReceiptCode(receiptCodeFor("K-T7-0001", at) ?? "")).toEqual({
      deviceNumber: 7,
      date: "2026-12-02",
      count: 1,
      part: null,
    });
  });

  it("refuses a wrong check digit, an unknown format, a date that doesn't exist, device 0", () => {
    expect(parseReceiptCode("R100226120200042021")).toBeNull();
    expect(parseReceiptCode("R200226120200042020")).toBeNull();
    expect(parseReceiptCode("R10022612020004202")).toBeNull();
    expect(parseReceiptCode("4006381333931")).toBeNull();
    const withCheck = (digits: string) => {
      let sum = 0;
      let weight = 3;
      for (let i = digits.length - 1; i >= 0; i--) {
        sum += Number(digits[i]) * weight;
        weight = 4 - weight;
      }
      return `R${digits}${(10 - (sum % 10)) % 10}`;
    };
    expect(parseReceiptCode(withCheck("10022602300004200"))).toBeNull(); // 30 February
    expect(parseReceiptCode(withCheck("10022613010004200"))).toBeNull(); // month 13
    expect(parseReceiptCode(withCheck("10022612000004200"))).toBeNull(); // day 0
    expect(parseReceiptCode(withCheck("10002612020004200"))).toBeNull(); // T0
    expect(parseReceiptCode(withCheck("10012802290000100"))).toEqual({
      deviceNumber: 1,
      date: "2028-02-29",
      count: 1,
      part: null,
    });
    expect(parseReceiptCode(withCheck("10012702290000100"))).toBeNull(); // 2027 isn't leap
  });

  it("round-trips every number and time it codes (property test)", () => {
    const random = mulberry32(42);
    for (let i = 0; i < 2000; i++) {
      const device = 1 + Math.floor(random() * 999);
      const count = 1 + Math.floor(random() * 99_999);
      const part = random() < 0.5 ? null : 1 + Math.floor(random() * 99);
      const day = new Date(Date.UTC(2000, 0, 1) + Math.floor(random() * 36_500) * 86_400_000);
      const date = day.toISOString().slice(0, 10);
      const number = `KL-1-T${device}-${String(count).padStart(4, "0")}${part ? `/${part}` : ""}`;
      const code = receiptCodeFor(number, `${date}T09:00:00.000+08:00`);
      expect(code).not.toBeNull();
      expect(parseReceiptCode(code ?? "")).toEqual({ deviceNumber: device, date, count, part });
      const whole = number.replace(/\/\d+$/, "");
      expect(whole.endsWith(receiptNumberEnding({ deviceNumber: device, count }))).toBe(true);
    }
  });
});

describe("receiptNumberEnding", () => {
  it("pads the count to 4 as receipt numbers do", () => {
    expect(receiptNumberEnding({ deviceNumber: 2, count: 42 })).toBe("-T2-0042");
    expect(receiptNumberEnding({ deviceNumber: 12, count: 12345 })).toBe("-T12-12345");
  });
});

describe("parseReceiptQuery", () => {
  it("reads a code, a whole number, a number without the outlet, or just the count", () => {
    expect(parseReceiptQuery("R100226120200042020")).toEqual({
      code: { deviceNumber: 2, date: "2026-12-02", count: 42, part: 2 },
    });
    expect(parseReceiptQuery("KL1-T2-0042/2")).toEqual({ ending: "-T2-0042", part: 2 });
    expect(parseReceiptQuery(" kl1-t2-0042 ")).toEqual({ ending: "-T2-0042", part: null });
    expect(parseReceiptQuery("T2-0042")).toEqual({ ending: "-T2-0042", part: null });
    expect(parseReceiptQuery("t12-42")).toEqual({ ending: "-T12-0042", part: null });
    expect(parseReceiptQuery("0042")).toEqual({ ending: "-0042", part: null });
    expect(parseReceiptQuery("42")).toEqual({ ending: "-0042", part: null });
    expect(parseReceiptQuery("12345/3")).toEqual({ ending: "-12345", part: 3 });
  });

  it("gives nothing for text that isn't a receipt number", () => {
    for (const text of ["", "  ", "milo", "0", "T0-0001", "123456", "KL1-T2-", "42/0", "42/100"]) {
      expect(parseReceiptQuery(text)).toBeNull();
    }
  });
});

/** Small seeded PRNG so the property test is reproducible without a dependency. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

import { gs1CheckDigit } from "../catalog/gs1";

/**
 * Receipt codes (ADR 0042): Code 128 text `R`, a format digit, the device's number (3 digits), the
 * receipt's local date (YYMMDD), the day's count (5 digits), the part (2 digits, `00` for a whole
 * order) and a GS1 check digit. `KL1-T2-0042/2` paid on 2 December 2026 is `R100226120200042020`.
 */

/** What a receipt code names. */
export type ReceiptCode = {
  /** `T2` → 2. */
  deviceNumber: number;
  /** The receipt's local date, YYYY-MM-DD. */
  date: string;
  /** The day's count on that device. */
  count: number;
  /** A split bill's part number; null for a whole order. */
  part: number | null;
};

/** Typed search text: a receipt code, or the end of a receipt number (`-T2-0042`, `-0042`). */
export type ReceiptQuery = { code: ReceiptCode } | { ending: string; part: number | null };

/** The receipt code's layout: format 1, device, YYMMDD, count, part, check. */
const CODE = /^R1(\d{3})(\d{2})(\d{2})(\d{2})(\d{5})(\d{2})(\d)$/;
/** The end of a receipt number: device, count, part. */
const NUMBER_END = /-T(\d{1,3})-(\d{4,5})(?:\/(\d{1,2}))?$/;

const pad = (value: number, length: number) => String(value).padStart(length, "0");

function realDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * `R1…` for a receipt number (`KL1-T2-0042`, `…/2`) issued at `issuedAt` (ISO with offset; its
 * first 10 characters are the local date). Null when it can't be coded (device not T1–T999,
 * count over 99,999, part over 99, a date outside 2000–2099).
 */
export function receiptCodeFor(receiptNumber: string, issuedAt: string): string | null {
  const number = NUMBER_END.exec(receiptNumber);
  const date = /^20(\d{2})-(\d{2})-(\d{2})/.exec(issuedAt);
  if (!number || !date) return null;
  const device = Number(number[1]);
  const part = number[3] === undefined ? 0 : Number(number[3]);
  if (device < 1 || (number[3] !== undefined && part < 1)) return null;
  const digits = `1${pad(device, 3)}${date[1]}${date[2]}${date[3]}${pad(Number(number[2]), 5)}${pad(part, 2)}`;
  return `R${digits}${gs1CheckDigit(digits)}`;
}

/**
 * A scanned or typed receipt code (either case, spaces dropped), or null; checks the check digit
 * and that the date is a real one.
 */
export function parseReceiptCode(text: string): ReceiptCode | null {
  const code = text.replace(/\s/g, "").toUpperCase();
  const match = CODE.exec(code);
  if (!match) return null;
  if (gs1CheckDigit(code.slice(1, -1)) !== Number(match[7])) return null;
  const [deviceNumber, year, month, day, count, part] = match.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (deviceNumber === 0 || !realDate(2000 + year, month, day)) return null;
  return {
    deviceNumber,
    date: `20${match[2]}-${match[3]}-${match[4]}`,
    count,
    part: part === 0 ? null : part,
  };
}

/**
 * What a receipt number with this code ends with: `-T2-0042` (count padded to 4 as
 * `nextReceiptNumber` does).
 */
export function receiptNumberEnding(code: Pick<ReceiptCode, "deviceNumber" | "count">): string {
  return `-T${code.deviceNumber}-${pad(code.count, 4)}`;
}

/** Typed search text: a code, `KL1-T2-0042/2`, `T2-0042`, `0042` or `42`. */
export function parseReceiptQuery(text: string): ReceiptQuery | null {
  const code = parseReceiptCode(text);
  if (code) return { code };
  const match = /(?:^|-)(?:T(\d{1,3})-)?(\d{1,5})(?:\/(\d{1,2}))?$/.exec(text.trim().toUpperCase());
  if (!match) return null;
  const count = Number(match[2]);
  const part = match[3] === undefined ? null : Number(match[3]);
  if (count < 1 || part === 0) return null;
  if (match[1] === undefined) return { ending: `-${pad(count, 4)}`, part };
  const device = Number(match[1]);
  return device < 1 ? null : { ending: receiptNumberEnding({ deviceNumber: device, count }), part };
}

import { type CodeProblem, normalizeCode } from "@openkedai/core";

/**
 * A product's barcodes with the code typed into the form's field added (ADR 0038): normalised
 * (a UPC-A becomes its 13-digit EAN-13), once only. An empty field leaves them as they are. Used
 * by the field's Add and by Save, so a code typed but not added yet isn't lost.
 */
export function withTypedCode(
  codes: readonly string[],
  typed: string,
): { ok: true; codes: string[] } | { ok: false; reason: CodeProblem } {
  if (typed.trim() === "") return { ok: true, codes: [...codes] };
  const normalized = normalizeCode(typed);
  if (!normalized.ok) return normalized;
  return {
    ok: true,
    codes: codes.includes(normalized.code) ? [...codes] : [...codes, normalized.code],
  };
}

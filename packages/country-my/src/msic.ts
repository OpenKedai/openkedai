import list from "../data/msic.json";

/**
 * Malaysia Standard Industrial Classification codes MyInvois accepts, with their descriptions
 * (English only, as LHDN publishes them). About 70 KB, so it lives apart from the pack.
 */
export const MSIC_CODES: ReadonlyMap<string, string> = new Map(list as [string, string][]);

/** The description of an MSIC code, or undefined when MyInvois doesn't know it. */
export function msicActivity(code: string): string | undefined {
  return MSIC_CODES.get(code.trim());
}

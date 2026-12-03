import { type Field, guessMapping, headerKey, type Mapping, MULTI_FIELDS } from "../fields";

/**
 * Another system's export file, recognised from its header (ADR 0038, product import): which
 * column means what, and what the system's cells need to mean the same here. Each preset says
 * where its column names come from; none is invented.
 */
export type Preset = {
  /** Stable id: travels with the preview and the save. */
  id: string;
  /** The system's name, used only to say what a file is. */
  name: string;
  /**
   * `sample`: built from a real export or the vendor's own template file; `docs`: from the
   * vendor's published column list only (the page says so in small print).
   */
  evidence: "sample" | "docs";
  /** Whether a header (as `headerKey`s) is this system's. */
  recognise(keys: ReadonlySet<string>): boolean;
  /** Column rules, first match wins; columns no rule names fall back to the header words. */
  columns: readonly ColumnRule[];
  options?: PresetOptions;
  /** Rows to leave out or fill in before mapping (WooCommerce's parent rows). */
  prepare?(table: Table): { table: Table; skipped: number };
};

export type ColumnRule = readonly [match: string | RegExp, field: Field | ""];

export type PresetOptions = {
  /** An empty price means the till asks for it (Loyverse, Zettle). */
  blankPriceIsOpen?: boolean;
  /** Category cells are paths ("Drinks > Hot"): the last part is the category. */
  categoryPath?: string;
  /** Category cells may list several categories, separated by commas: the first is taken. */
  categoryList?: boolean;
  /** Option values that only mean "no variant" (Shopify's "Default Title"). */
  defaultVariants?: readonly string[];
  /** The system's words for a field's yes and no, lower case; `otherwise` for any other text. */
  words?: Partial<Record<Field, { values: Record<string, boolean>; otherwise?: boolean }>>;
};

export type Table = { header: string[]; records: { line: number; cells: string[] }[] };

/** The preset's mapping of a header: its rules, then the header words for columns left over. */
export function presetMapping(preset: Preset, header: readonly string[]): Mapping {
  const ruled: (Field | "" | undefined)[] = header.map((name) => {
    const key = headerKey(name);
    for (const [match, field] of preset.columns) {
      if (typeof match === "string" ? key === match : match.test(name.trim())) return field;
    }
    return undefined;
  });
  const taken = new Set<Field>();
  const result: Mapping = ruled.map((field) => {
    if (field === undefined || field === "") return field ?? "";
    if (!MULTI_FIELDS.includes(field)) {
      if (taken.has(field)) return "";
      taken.add(field);
    }
    return field;
  });
  const guessed = guessMapping(header);
  return result.map((field, index) => {
    if (ruled[index] !== undefined) return field;
    const guess = guessed[index] ?? "";
    if (guess === "" || guess === "id") return "";
    if (!MULTI_FIELDS.includes(guess)) {
      if (taken.has(guess)) return "";
      taken.add(guess);
    }
    return guess;
  });
}

/** Whether all of `names` (as `headerKey`s) are in the header. */
export const hasAll = (keys: ReadonlySet<string>, ...names: string[]) =>
  names.every((name) => keys.has(name));

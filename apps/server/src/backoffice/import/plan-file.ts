import {
  emptyPlan,
  IMPORT_LIMITS,
  type ImportContext,
  type ImportPlan,
  planOwnFormat,
  planRows,
} from "../product-csv";
import type { Encoding } from "./decode";
import { type Field, guessMapping, isOwnFormat, LATER_FIELDS, type Mapping } from "./fields";
import { type FileNote, prepareRows } from "./prepare";
import { PRESETS, presetById, recognise } from "./presets";
import { presetMapping } from "./presets/preset";
import { readTable } from "./table";

/**
 * Any file into an import plan (ADR 0038): read it (CSV in any common encoding and separator,
 * or an Excel workbook's first sheet), tell where it's from, map its columns (the owner's
 * mapping when given, else the preset's or a guess from the header) and plan the rows. The
 * options as used come back with the preview, and the save sends them again: the same file with
 * the same options gives the same plan, and the fingerprint covers both.
 */

export type ImportOptions = { source?: string; encoding?: Encoding; mapping?: Mapping };
export type ResolvedOptions = { source: string; encoding?: Encoding; mapping: Mapping };

export type FilePreview = ImportPlan & {
  file: { kind: "csv" | "xlsx" | "unknown"; encoding?: Encoding };
  /** Where the file is from: as recognised, and as used (the owner may choose another). */
  source: { id: string; detected: string; evidence?: "sample" | "docs" };
  /** Each column of the file: its header, what it's read as, and its first cells. */
  columns: { name: string; field: Field | ""; samples: string[] }[];
  /** Columns with something in them that aren't imported. */
  ignored: string[];
  /** Columns of cost and stock (ADR 0040): imported as each item's cost and a stock count. */
  later: string[];
  notes: FileNote[];
  options: ResolvedOptions;
  /** The systems the import knows, for the page's "Where is this file from?". */
  sources: { id: string; name: string; evidence: "sample" | "docs" }[];
};

const SOURCES = PRESETS.map(({ id, name, evidence }) => ({ id, name, evidence }));

const SAMPLES = 3;
const SAMPLE_LENGTH = 40;

export function planFile(
  bytes: Uint8Array,
  options: ImportOptions,
  context: ImportContext,
): FilePreview {
  const read = readTable(bytes, options.encoding);
  if ("key" in read) {
    return {
      ...emptyPlan(),
      fileErrors: [read],
      file: { kind: "unknown" },
      source: { id: options.source ?? "other", detected: "other" },
      columns: [],
      ignored: [],
      later: [],
      notes: [],
      options: { source: options.source ?? "other", mapping: [] },
      sources: SOURCES,
    };
  }
  const { table } = read;
  const own = isOwnFormat(table.header);
  const detected = own ? "openkedai" : (recognise(table.header)?.id ?? "other");
  const source = options.source ?? detected;
  const preset = presetById(source);
  const resolved: ResolvedOptions = {
    source,
    ...(read.encoding && { encoding: read.encoding }),
    mapping: [],
  };
  const notes: FileNote[] = [];
  let plan: ImportPlan;
  if (table.records.length > IMPORT_LIMITS.rows) {
    resolved.mapping = guessMapping(table.header);
    plan = {
      ...emptyPlan(),
      fileErrors: [{ key: "office.import.error.tooMany", params: { max: IMPORT_LIMITS.rows } }],
    };
  } else if (source === "openkedai") {
    // OpenKedai's own file: its header is the mapping, checked as strictly as ever.
    resolved.mapping = guessMapping(table.header);
    plan = planOwnFormat(
      { ...table, ...(read.separator && { separator: read.separator }) },
      context,
    );
  } else {
    const given = options.mapping;
    if (given && given.length !== table.header.length) {
      resolved.mapping = guessMapping(table.header);
      plan = { ...emptyPlan(), fileErrors: [{ key: "office.import.error.mapping" }] };
    } else {
      resolved.mapping =
        given ?? (preset ? presetMapping(preset, table.header) : guessMapping(table.header));
      const decimalComma = read.separator === ";" || read.separator === "\t";
      const prepared = prepareRows(table, resolved.mapping, preset, {
        pack: context.pack,
        defaultTaxCode: context.defaults.taxCode,
        decimalComma,
      });
      if ("fileErrors" in prepared) plan = { ...emptyPlan(), fileErrors: prepared.fileErrors };
      else {
        notes.push(...prepared.notes);
        plan = planRows(prepared.rows, context, { decimalComma });
      }
    }
  }

  const filled = (index: number) =>
    table.records.some((record) => (record.cells[index] ?? "").trim() !== "");
  const ignored = table.header.filter(
    (_, index) => (resolved.mapping[index] ?? "") === "" && filled(index),
  );
  const later = table.header.filter((_, index) =>
    LATER_FIELDS.includes(resolved.mapping[index] as Field),
  );
  if (source !== "openkedai") {
    notes.push({ key: "office.import.note.tax", params: { code: context.defaults.taxCode } });
    if (ignored.some((name) => /modifier|pilihan tambahan|加料|配料/i.test(name))) {
      notes.push({ key: "office.import.note.modifiers" });
    }
  }
  return {
    ...plan,
    file: { kind: read.kind, ...(read.encoding && { encoding: read.encoding }) },
    source: {
      id: source,
      detected,
      ...(preset && { evidence: preset.evidence }),
    },
    columns: table.header.map((name, index) => ({
      name,
      field: resolved.mapping[index] ?? "",
      samples: table.records
        .slice(0, SAMPLES)
        .map((record) => (record.cells[index] ?? "").trim().slice(0, SAMPLE_LENGTH)),
    })),
    ignored,
    later,
    notes,
    options: resolved,
    sources: SOURCES,
  };
}

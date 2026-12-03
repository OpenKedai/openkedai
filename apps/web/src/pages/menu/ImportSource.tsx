import { useState } from "react";
import { t } from "../../lib/i18n";
import {
  IMPORT_ENCODINGS,
  IMPORT_FIELDS,
  type ImportEncoding,
  type ImportField,
  type ImportOptions,
  type ImportPreview,
  problemText,
  remap,
} from "../../lib/import";
import { Button, Field, Select } from "../../ui/controls";
import { Card } from "../../ui/layout";

/**
 * The mapping step (ADR 0038): where the file is from (recognised from its columns, changeable),
 * its text encoding, and what each column is read as. Every change asks the hub for a new
 * preview; the options it answers with are the ones the save sends.
 */
export function ImportSource({
  preview,
  busy,
  onChange,
}: {
  preview: ImportPreview;
  busy: boolean;
  onChange: (options: Partial<ImportOptions>) => void;
}) {
  const { source, options, file } = preview;
  // A recognised file maps itself: its columns are a click away. Any other file starts on them.
  const [showColumns, setShowColumns] = useState(options.source === "other");
  const named = preview.sources.find((candidate) => candidate.id === options.source);
  const detected = preview.sources.find((candidate) => candidate.id === source.detected);
  const sourceName = (id: string) =>
    id === "openkedai"
      ? t("office.import.source.openkedai")
      : id === "other"
        ? t("office.import.source.other")
        : (preview.sources.find((candidate) => candidate.id === id)?.name ?? id);

  return (
    <Card>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("office.import.source")}
          hint={
            source.detected === "other"
              ? t("office.import.source.notDetected")
              : t("office.import.source.detected", {
                  name: detected?.name ?? sourceName(source.detected),
                })
          }
        >
          {(id) => (
            <Select
              id={id}
              value={options.source}
              disabled={busy}
              data-testid="import-source"
              // A new source starts from its own column rules, not the old mapping.
              onChange={(event) =>
                onChange({
                  source: event.target.value,
                  ...(options.encoding && { encoding: options.encoding }),
                })
              }
            >
              <option value="openkedai">{sourceName("openkedai")}</option>
              {preview.sources.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
              <option value="other">{sourceName("other")}</option>
            </Select>
          )}
        </Field>
        {file.kind === "csv" ? (
          <Field label={t("office.import.encoding")}>
            {(id) => (
              <Select
                id={id}
                value={options.encoding ?? "utf-8"}
                disabled={busy}
                data-testid="import-encoding"
                onChange={(event) =>
                  onChange({ ...options, encoding: event.target.value as ImportEncoding })
                }
              >
                {IMPORT_ENCODINGS.map((encoding) => (
                  <option key={encoding} value={encoding}>
                    {t(`office.import.encoding.${encoding}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : (
          file.kind === "xlsx" && (
            <p className="self-end text-sm text-muted">{t("office.import.excelFile")}</p>
          )
        )}
      </div>
      {named?.evidence === "docs" && (
        <p className="mt-2 text-xs text-quiet" data-testid="import-docs-only">
          {t("office.import.source.docs", { name: named.name })}
        </p>
      )}

      {preview.columns.length > 0 && (
        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">{t("office.import.mapping")}</h3>
              {showColumns && (
                <p className="text-sm text-muted">{t("office.import.mappingHint")}</p>
              )}
            </div>
            <Button onClick={() => setShowColumns(!showColumns)}>
              {showColumns ? t("office.import.hideMapping") : t("office.import.showMapping")}
            </Button>
          </div>
          {showColumns && (
            <MappingTable
              preview={preview}
              busy={busy}
              onChange={(index, field) => onChange(remap(options, index, field))}
            />
          )}
        </div>
      )}
    </Card>
  );
}

function MappingTable({
  preview,
  busy,
  onChange,
}: {
  preview: ImportPreview;
  busy: boolean;
  onChange: (index: number, field: ImportField | "") => void;
}) {
  return (
    <div className="overflow-hidden rounded-lg ring-1 ring-border">
      <div className="hidden grid-cols-2 gap-3 bg-subtle px-3 py-2 text-xs font-medium tracking-wide text-quiet uppercase sm:grid">
        <span>{t("office.import.columnName")}</span>
        <span>{t("office.import.importAs")}</span>
      </div>
      <ul className="divide-y divide-border-soft" data-testid="import-mapping">
        {preview.columns.map((column, index) => {
          const samples = column.samples.filter(Boolean);
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a file's columns never reorder.
              key={index}
              className="grid gap-2 px-3 py-2.5 sm:grid-cols-2 sm:items-center sm:gap-3"
            >
              <div className="min-w-0">
                <span className="block font-medium break-words text-ink">{column.name || "—"}</span>
                {samples.length > 0 && (
                  <span className="block truncate text-xs text-quiet" title={samples.join(" · ")}>
                    {t("office.import.example")}: {samples.join(" · ")}
                  </span>
                )}
              </div>
              <Select
                aria-label={t("office.import.importAs")}
                value={column.field}
                disabled={busy}
                onChange={(event) => onChange(index, event.target.value as ImportField | "")}
              >
                <option value="">{t("office.import.field.none")}</option>
                {IMPORT_FIELDS.map((field) => (
                  <option key={field} value={field}>
                    {t(`office.import.field.${field}`)}
                  </option>
                ))}
              </Select>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** What reading the file did: notes, columns left out, columns kept for later. */
export function ImportNotes({ preview }: { preview: ImportPreview }) {
  const lines = [
    ...preview.notes.map((note) => problemText(note, t)),
    ...(preview.ignored.length > 0
      ? [t("office.import.ignored", { columns: preview.ignored.join(", ") })]
      : []),
    ...(preview.later.length > 0
      ? [t("office.import.later", { columns: preview.later.join(", ") })]
      : []),
  ];
  if (lines.length === 0) return null;
  return (
    <div className="rounded-lg bg-subtle px-4 py-3 text-sm text-ink-soft ring-1 ring-border">
      <p className="font-medium text-ink">{t("office.import.notesTitle")}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5" data-testid="import-notes">
        {lines.map((line) => (
          <li key={line} className="break-words">
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

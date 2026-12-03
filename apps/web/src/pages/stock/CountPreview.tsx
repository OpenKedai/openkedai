import { useState } from "react";
import { intlTag, t } from "../../lib/i18n";
import { pageOf, problemText } from "../../lib/import";
import { differenceText, type CountPreview as Preview, quantityText } from "../../lib/stock";
import { Button, Checkbox } from "../../ui/controls";
import { Cell, Notice, Table } from "../../ui/layout";

const format = (n: number) => n.toLocaleString(intlTag());

const TONES = {
  changes: "bg-primary-soft text-primary-strong ring-primary-tint",
  unchanged: "bg-sunken text-muted ring-border",
  error: "bg-danger-soft text-danger-ink ring-danger-line",
} as const;

/** The preview's counts: items that differ, items as expected, rows with errors. */
export function CountSummary({ preview }: { preview: Preview }) {
  const counts = (["changes", "unchanged", "error"] as const).filter(
    (kind) => preview.summary[kind] > 0,
  );
  return (
    <ul className="flex flex-wrap gap-2" data-testid="take-counts">
      {counts.map((kind) => (
        <li
          key={kind}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium tabular-nums ring-1 ${TONES[kind]}`}
        >
          {t(`office.stock.take.counts.${kind}`, { count: format(preview.summary[kind]) })}
        </li>
      ))}
    </ul>
  );
}

/** Devices not seen in the last hour: their sales may be counted twice (ADR 0040). */
export function StaleDevices({ preview }: { preview: Preview }) {
  if (preview.staleDevices.length === 0) return null;
  const names = preview.staleDevices
    .map((device) =>
      device.lastSeenAt ? device.name : t("office.stock.neverSeen", { name: device.name }),
    )
    .join(", ");
  return <Notice tone="error">{t("office.stock.staleDevices", { names })}</Notice>;
}

/** Problems with the whole file: it isn't a stock take at all. */
export function TakeFileProblems({ preview }: { preview: Preview }) {
  return (
    <Notice tone="error">
      <p className="font-medium">{t("office.stock.take.fileProblem")}</p>
      <ul className="mt-1 list-disc pl-5">
        {preview.fileErrors.map((error) => (
          <li key={`${error.key}-${JSON.stringify(error.params ?? {})}`}>
            {problemText(error, t)}
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/**
 * The file's rows with what each item is expected to have, what was counted and the difference.
 * Rows with errors come first, and only those show while there are any.
 */
export function CountRows({ preview }: { preview: Preview }) {
  const [onlyErrors, setOnlyErrors] = useState(preview.summary.error > 0);
  const [page, setPage] = useState(0);
  const sorted = [...preview.rows].sort(
    (a, b) => Number(b.errors.length > 0) - Number(a.errors.length > 0) || a.line - b.line,
  );
  const shown = pageOf(sorted, onlyErrors, page);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {preview.summary.error > 0 ? (
          <Checkbox
            label={t("office.import.onlyErrors")}
            checked={onlyErrors}
            onChange={(on) => {
              setOnlyErrors(on);
              setPage(0);
            }}
          />
        ) : (
          <span />
        )}
        <p className="text-sm text-muted tabular-nums" aria-live="polite">
          {t("office.import.showing", {
            from: format(shown.from),
            to: format(shown.to),
            total: format(shown.total),
          })}
        </p>
      </div>
      <Table
        head={[
          { label: t("office.import.line"), numeric: true, wide: true },
          t("office.stock.item"),
          { label: t("office.stock.count.expected"), numeric: true, wide: true },
          { label: t("office.stock.count.counted"), numeric: true },
          { label: t("office.stock.count.difference"), numeric: true },
        ]}
      >
        {shown.rows.map((row) => (
          <tr key={row.line} className={row.errors.length > 0 ? "bg-danger-soft/40" : ""}>
            <Cell numeric wide className="align-top text-quiet">
              {row.line}
            </Cell>
            <Cell className="min-w-[10rem] align-top">
              {row.name && <span className="font-medium break-words text-ink">{row.name}</span>}
              {/* Phones have no Line column: the line goes under the name. */}
              <span className="block text-xs text-quiet sm:hidden">
                {t("office.import.line")} {row.line}
              </span>
              {row.errors.length > 0 && (
                <ul className="space-y-0.5 text-sm">
                  {row.errors.map((error) => (
                    <li key={`${error.key}-${error.column ?? ""}`} className="text-danger">
                      {problemText(error, t)}
                    </li>
                  ))}
                </ul>
              )}
            </Cell>
            <Cell numeric wide className="align-top whitespace-nowrap text-muted">
              {row.expected === undefined ? "—" : quantityText(row.expected, row.unit)}
            </Cell>
            <Cell numeric className="align-top whitespace-nowrap">
              {row.counted === undefined ? "—" : quantityText(row.counted, row.unit)}
            </Cell>
            <Cell
              numeric
              className={`align-top whitespace-nowrap font-medium ${
                !row.difference ? "text-quiet" : row.difference < 0 ? "text-danger" : "text-success"
              }`}
            >
              {row.difference === undefined ? "—" : differenceText(row.difference, row.unit)}
            </Cell>
          </tr>
        ))}
      </Table>
      {shown.pages > 1 && (
        <div className="flex justify-end gap-2">
          <Button onClick={() => setPage(shown.page - 1)} disabled={shown.page === 0}>
            {t("office.import.previous")}
          </Button>
          <Button onClick={() => setPage(shown.page + 1)} disabled={shown.page >= shown.pages - 1}>
            {t("office.import.next")}
          </Button>
        </div>
      )}
    </div>
  );
}

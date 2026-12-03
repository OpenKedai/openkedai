import { useState } from "react";
import { type Currency, money } from "../../lib/format";
import { intlTag, t } from "../../lib/i18n";
import {
  type ImportAction,
  type ImportPreview as Preview,
  type PreviewRow,
  pageOf,
  problemText,
} from "../../lib/import";
import { priceText, tareInput } from "../../lib/measure";
import { quantityText } from "../../lib/stock";
import { Button, Checkbox } from "../../ui/controls";
import { Cell, Notice, Table } from "../../ui/layout";

const ACTION_TONES: Record<ImportAction, string> = {
  create: "bg-success-soft text-success-ink ring-success-line",
  update: "bg-primary-soft text-primary-strong ring-primary-tint",
  unchanged: "bg-sunken text-muted ring-border",
  error: "bg-danger-soft text-danger-ink ring-danger-line",
};

/** New categories named in the summary; the count says how many there are in all. */
const MAX_CATEGORIES = 12;

function ActionChip({ action }: { action: ImportAction }) {
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ${ACTION_TONES[action]}`}
    >
      {t(`office.import.action.${action}`)}
    </span>
  );
}

/** The preview's counts: new, to update, unchanged, with errors. */
export function ImportCounts({ preview }: { preview: Preview }) {
  const { summary } = preview;
  // Only the counts that aren't zero (a first import is all new).
  const counts = (["create", "update", "unchanged", "error"] as const).filter(
    (action) => summary[action] > 0,
  );
  const categories = summary.newCategories;
  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-2" data-testid="import-counts">
        {counts.map((action) => (
          <li
            key={action}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium tabular-nums ring-1 ${ACTION_TONES[action]}`}
          >
            {t(`office.import.counts.${action}`, { count: format(summary[action]) })}
          </li>
        ))}
        {/* Stock counts and costs the file sets (ADR 0040). */}
        {(["stock", "cost"] as const).map(
          (kind) =>
            (summary[kind] ?? 0) > 0 && (
              <li
                key={kind}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium tabular-nums ring-1 ${ACTION_TONES.unchanged}`}
              >
                {summary[kind] === 1
                  ? t(`office.import.counts.${kind}One`)
                  : t(`office.import.counts.${kind}`, { count: format(summary[kind] ?? 0) })}
              </li>
            ),
        )}
      </ul>
      {categories.length > 0 && (
        <p className="text-sm text-muted">
          {t("office.import.newCategories", {
            count: format(categories.length),
            names: `${categories.slice(0, MAX_CATEGORIES).join(", ")}${categories.length > MAX_CATEGORIES ? ", …" : ""}`,
          })}
        </p>
      )}
    </div>
  );
}

const format = (n: number) => n.toLocaleString(intlTag());

/**
 * The rows of a preview, a hundred at a time so 2,000 rows stay quick. When rows have errors,
 * only those show at first (Excel users fix them, then choose the file again).
 */
export function ImportRows({ preview, currency }: { preview: Preview; currency: Currency }) {
  const [onlyErrors, setOnlyErrors] = useState(preview.summary.error > 0);
  const [page, setPage] = useState(0);
  const shown = pageOf(preview.rows, onlyErrors, page);
  const pager = shown.pages > 1 && (
    <div className="flex items-center gap-2">
      <Button onClick={() => setPage(shown.page - 1)} disabled={shown.page === 0}>
        {t("office.import.previous")}
      </Button>
      <Button onClick={() => setPage(shown.page + 1)} disabled={shown.page >= shown.pages - 1}>
        {t("office.import.next")}
      </Button>
    </div>
  );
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
          { label: t("office.import.line"), numeric: true },
          { label: t("office.import.action"), wide: true },
          t("office.menu.name"),
          { label: t("office.menu.price"), numeric: true },
          { label: t("office.import.problems"), wide: true },
        ]}
      >
        {shown.rows.map((row) => (
          <Row key={row.line} row={row} currency={currency} />
        ))}
      </Table>
      {pager && <div className="flex justify-end">{pager}</div>}
    </div>
  );
}

function Row({ row, currency }: { row: PreviewRow; currency: Currency }) {
  const { values } = row;
  const problems = row.errors.map((error) => problemText(error, t));
  const notes = (row.notes ?? []).map((note) => problemText(note, t));
  const list = problems.length + notes.length > 0 && (
    <ul className="space-y-0.5">
      {problems.map((text, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a row's problems never reorder.
        <li key={`e${index}`} className="text-danger">
          {text}
        </li>
      ))}
      {notes.map((text, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a row's notes never reorder.
        <li key={`n${index}`} className="text-quiet">
          {text}
        </li>
      ))}
    </ul>
  );
  const codes = [values.sku, ...values.barcodes].filter(Boolean).join(" · ");
  // Items sold by weight or length (ADR 0039): the scale code and tare under the name.
  const scale = [
    values.scaleCode && t("office.import.scaleCode", { code: values.scaleCode }),
    values.unit &&
      values.tare > 0 &&
      t("office.import.tare", { tare: `${tareInput(values.tare)} ${values.unit}` }),
  ]
    .filter(Boolean)
    .join(" · ");
  // Stock, cost and variant (ADR 0040).
  const stock = [
    values.variantLabel && t("office.import.variantInfo", { label: values.variantLabel }),
    row.stock &&
      t("office.import.stockChange", {
        from: quantityText(row.stock.expected, values.unit),
        to: quantityText(row.stock.counted, values.unit),
      }),
    row.cost !== undefined && t("office.import.costValue", { cost: money(row.cost, currency) }),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <tr className={row.errors.length > 0 ? "bg-danger-soft/40" : ""}>
      <Cell numeric className="align-top text-quiet">
        {row.line}
      </Cell>
      <Cell wide className="align-top">
        <ActionChip action={row.action} />
      </Cell>
      <Cell className="min-w-[10rem] align-top">
        <span className="font-medium break-words text-ink">{values.name || "—"}</span>
        {codes && <span className="block font-mono text-xs break-words text-quiet">{codes}</span>}
        {scale && <span className="block text-xs text-quiet tabular-nums">{scale}</span>}
        {stock && <span className="block text-xs text-quiet tabular-nums">{stock}</span>}
        {/* On phones the action and the problems sit under the name. */}
        <span className="mt-1 block sm:hidden">
          <ActionChip action={row.action} />
        </span>
        {list && <div className="mt-1 text-sm sm:hidden">{list}</div>}
      </Cell>
      <Cell numeric className="align-top whitespace-nowrap">
        {values.openPrice && !values.price ? (
          <span className="text-muted">{t("office.menu.openPrice")}</span>
        ) : values.price === null ? (
          "—"
        ) : (
          priceText({ price: values.price, unit: values.unit }, currency)
        )}
      </Cell>
      <Cell wide className="min-w-[13rem] align-top">
        {list}
      </Cell>
    </tr>
  );
}

/** File-level problems: the file can't be read as a product list at all. */
export function FileProblems({ preview }: { preview: Preview }) {
  return (
    <Notice tone="error">
      <p className="font-medium">{t("office.import.fileProblem")}</p>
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

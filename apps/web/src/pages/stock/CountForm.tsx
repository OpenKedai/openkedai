import { useMutation } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { post } from "../../lib/api";
import { intlTag, t } from "../../lib/i18n";
import { differenceText, quantityText, readQuantity, type StockRowView } from "../../lib/stock";
import { Button, Field, TextArea, TextInput } from "../../ui/controls";
import { Cell, Dialog, ErrorNotice, Notice, Table } from "../../ui/layout";
import { useStockSaved } from "./lines";

/** Rows drawn at once: a shop with thousands of goods counts a shelf at a time by searching. */
const MAX_ROWS = 100;

/**
 * Counting in the browser: type what is on the shelf for some items; each becomes a count, its
 * expected level read by the hub when saved. Items left empty keep their stock.
 */
export function CountForm({
  rows,
  first,
  onClose,
  onDone,
}: {
  rows: readonly StockRowView[];
  first?: string | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const saved = useStockSaved();
  const save = useMutation({
    mutationFn: (body: { lines: unknown[] }) =>
      post<{ lines: number }>("/api/admin/stock/counts", body),
    onSuccess: async (result) => {
      await saved();
      onDone(
        result.lines === 1
          ? t("office.stock.count.doneOne")
          : t("office.stock.count.done", { count: result.lines }),
      );
    },
  });

  const words = deferred.trim().toLowerCase();
  const found = rows.filter(
    (row) =>
      row.productId === first ||
      !words ||
      `${row.name} ${row.sku ?? ""} ${row.variantLabel ?? ""}`.toLowerCase().includes(words),
  );
  const shown = [...found]
    .sort((a, b) => Number(b.productId === first) - Number(a.productId === first))
    .slice(0, MAX_ROWS);
  const typed = Object.entries(counts).filter(([, text]) => text.trim() !== "");

  const submit = () => {
    if (typed.length === 0) return setProblem(t("office.stock.count.none"));
    const lines = [];
    for (const [productId, text] of typed) {
      const row = rows.find((each) => each.productId === productId);
      const counted = readQuantity(text, row?.unit, "zeroOrMore");
      if (counted === null)
        return setProblem(t("office.stock.error.counted", { value: text.trim() }));
      lines.push({ productId, counted });
    }
    setProblem(undefined);
    save.mutate({ lines, ...(note.trim() && { note: note.trim() }) });
  };

  return (
    <Dialog title={t("office.stock.count.title")} onClose={onClose} wide>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="text-sm text-muted">{t("office.stock.count.intro")}</p>
        {rows.length > 8 && (
          <Field label={t("office.stock.search")}>
            {(id) => (
              <TextInput
                id={id}
                type="search"
                autoComplete="off"
                placeholder={t("office.stock.searchPlaceholder")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            )}
          </Field>
        )}
        <Table
          head={[
            t("office.stock.item"),
            { label: t("office.stock.count.expected"), numeric: true, wide: true },
            { label: t("office.stock.count.counted"), numeric: true },
            { label: t("office.stock.count.difference"), numeric: true },
          ]}
        >
          {shown.map((row) => {
            const text = counts[row.productId] ?? "";
            const counted = text.trim() ? readQuantity(text, row.unit, "zeroOrMore") : null;
            const difference = counted === null ? null : counted - row.onHand;
            return (
              <tr key={row.productId}>
                <Cell>
                  <span className="font-medium text-ink">{row.name}</span>
                  <span className="block text-xs text-quiet tabular-nums sm:hidden">
                    {t("office.stock.count.expected")}: {quantityText(row.onHand, row.unit)}
                  </span>
                </Cell>
                <Cell numeric wide className="whitespace-nowrap">
                  {quantityText(row.onHand, row.unit)}
                </Cell>
                <Cell numeric>
                  <div className="ml-auto w-28">
                    <TextInput
                      inputMode="decimal"
                      autoComplete="off"
                      autoFocus={row.productId === first}
                      aria-label={t("office.stock.count.countedOf", { name: row.name })}
                      className="text-right tabular-nums"
                      value={text}
                      onChange={(event) =>
                        setCounts({ ...counts, [row.productId]: event.target.value })
                      }
                    />
                  </div>
                </Cell>
                <Cell
                  numeric
                  className={`whitespace-nowrap ${
                    difference === null ? "text-faint" : difference < 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {difference === null ? "—" : differenceText(difference, row.unit)}
                </Cell>
              </tr>
            );
          })}
        </Table>
        {found.length > shown.length && (
          <p className="text-sm text-quiet">
            {t("office.stock.count.showing", {
              shown: shown.length.toLocaleString(intlTag()),
              total: found.length.toLocaleString(intlTag()),
            })}
          </p>
        )}
        <Field label={t("office.optional", { label: t("office.stock.note") })}>
          {(id) => (
            <TextArea
              id={id}
              rows={2}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
        {problem && <Notice tone="error">{problem}</Notice>}
        <ErrorNotice error={save.error} />
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button onClick={onClose}>{t("office.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {save.isPending
              ? t("office.saving")
              : typed.length === 1
                ? t("office.stock.count.saveOne")
                : t("office.stock.count.save", { count: typed.length })}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

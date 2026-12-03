import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { type Currency, parsePrice, priceInput } from "../../lib/format";
import { t } from "../../lib/i18n";
import { menuQuery, type Product } from "../../lib/menu";
import { Button, FormButtons, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice, Notice } from "../../ui/layout";

type Row = { label: string; price: string; sku: string };
const empty = (): Row => ({ label: "", price: "", sku: "" });

/**
 * Make variants of an item (ADR 0040): a label each ("S", "Red / L"), and a price or SKU only
 * where it differs. The hub names each after the item ("T-shirt S") and copies its settings.
 */
export function MakeVariants({
  product,
  currency,
  onClose,
  onDone,
}: {
  product: Product;
  currency: Currency;
  onClose: () => void;
  onDone: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([empty(), empty(), empty()]);
  const [problem, setProblem] = useState<string>();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (variants: { label: string; price?: number; sku?: string }[]) =>
      post(`/api/admin/products/${encodeURIComponent(product.id)}/variants`, { variants }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: menuQuery.queryKey });
      await queryClient.invalidateQueries({ queryKey: ["stock"] });
      onDone();
    },
  });
  const filled = rows.filter((row) => row.label.trim() || row.price.trim() || row.sku.trim());
  const change = (index: number, changes: Partial<Row>) =>
    setRows(rows.map((row, at) => (at === index ? { ...row, ...changes } : row)));

  const submit = () => {
    if (filled.length === 0 || filled.some((row) => !row.label.trim()))
      return setProblem(t("office.variants.labelNeeded"));
    const seen = new Set<string>();
    const variants = [];
    for (const row of filled) {
      const label = row.label.trim();
      if (seen.has(label.toLowerCase()))
        return setProblem(t("office.variants.labelTwice", { label }));
      seen.add(label.toLowerCase());
      const price = row.price.trim() ? parsePrice(row.price, currency) : undefined;
      if (price === null || (price !== undefined && price < 0))
        return setProblem(t("office.menu.error.price"));
      variants.push({
        label,
        ...(price !== undefined && { price }),
        ...(row.sku.trim() && { sku: row.sku.trim() }),
      });
    }
    setProblem(undefined);
    save.mutate(variants);
  };

  const example = `${product.name} ${rows[0]?.label.trim() || "S"}`;
  const cell = "min-w-0";
  return (
    <Dialog title={t("office.variants.title", { name: product.name })} onClose={onClose} wide>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="text-sm text-muted">{t("office.variants.intro", { example })}</p>
        <div className="space-y-2">
          <div className="hidden grid-cols-[1fr_8rem_10rem_2.5rem] gap-2 text-xs font-medium tracking-wide text-quiet uppercase sm:grid">
            <span>{t("office.variants.label")}</span>
            <span>{t("office.variants.price", { symbol: currency.symbol })}</span>
            <span>{t("office.variants.sku")}</span>
          </div>
          {rows.map((row, index) => {
            const number = index + 1;
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are only added or removed by their own button.
                key={index}
                className="grid grid-cols-[1fr_1fr_2.5rem] gap-2 rounded-lg bg-subtle p-2 ring-1 ring-border sm:grid-cols-[1fr_8rem_10rem_2.5rem] sm:bg-transparent sm:p-0 sm:ring-0"
              >
                <TextInput
                  aria-label={t("office.variants.labelOf", { number })}
                  placeholder={t("office.variants.label")}
                  maxLength={60}
                  autoFocus={index === 0}
                  className={`${cell} col-span-2 sm:col-span-1`}
                  value={row.label}
                  onChange={(e) => change(index, { label: e.target.value })}
                />
                <TextInput
                  aria-label={t("office.variants.priceOf", { number })}
                  inputMode="decimal"
                  placeholder={priceInput(product.price, currency)}
                  className={`${cell} tabular-nums`}
                  value={row.price}
                  onChange={(e) => change(index, { price: e.target.value })}
                />
                <TextInput
                  aria-label={t("office.variants.skuOf", { number })}
                  placeholder={t("office.variants.sku")}
                  maxLength={40}
                  autoComplete="off"
                  spellCheck={false}
                  className={cell}
                  value={row.sku}
                  onChange={(e) => change(index, { sku: e.target.value })}
                />
                <button
                  type="button"
                  aria-label={t("office.variants.removeRow", { number })}
                  title={t("office.variants.removeRow", { number })}
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, at) => at !== index))}
                  className="col-start-3 row-start-1 inline-flex size-10 items-center justify-center rounded-lg text-quiet hover:bg-hover-strong hover:text-danger disabled:text-faint sm:col-start-auto sm:row-start-auto"
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4" fill="none">
                    <path
                      d="M5 5l10 10M15 5L5 15"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            );
          })}
          <Button
            variant="ghost"
            onClick={() => setRows([...rows, empty()])}
            disabled={rows.length >= 50}
          >
            {t("office.variants.addRow")}
          </Button>
        </div>
        {problem && <Notice tone="error">{problem}</Notice>}
        <ErrorNotice error={save.error} />
        <FormButtons
          pending={save.isPending}
          onCancel={onClose}
          saveLabel={
            filled.length === 1
              ? t("office.variants.createOne")
              : t("office.variants.create", { count: filled.length })
          }
        />
      </form>
    </Dialog>
  );
}

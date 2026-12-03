import { STOCK_REASONS, type StockReason } from "@openkedai/core";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { Product } from "../../lib/menu";
import { readQuantity } from "../../lib/stock";
import { Field, FormButtons, Select, TextArea } from "../../ui/controls";
import { Dialog, ErrorNotice, Notice } from "../../ui/layout";
import { ItemFinder } from "./ItemFinder";
import { LineList, QuantityInput, useStockSaved } from "./lines";

type Way = "remove" | "add";
type Line = { product: Product; way: Way; amount: string };

/** Reasons that usually add stock; the others usually take it off. */
const ADDING: readonly StockReason[] = ["found"];

/** Stock changed for a reason (damaged, expired, found…), with a note; Other needs one. */
export function AdjustForm({
  products,
  first,
  onClose,
  onDone,
}: {
  products: readonly Product[];
  first?: Product | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState<StockReason>("damaged");
  const way: Way = ADDING.includes(reason) ? "add" : "remove";
  const [lines, setLines] = useState<Line[]>(first ? [{ product: first, way, amount: "" }] : []);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const saved = useStockSaved();
  const save = useMutation({
    mutationFn: (body: { lines: unknown[]; reason: StockReason; note?: string }) =>
      post("/api/admin/stock/adjust", body),
    onSuccess: async (_, body) => {
      await saved();
      onDone(
        body.lines.length === 1
          ? t("office.stock.adjust.doneOne")
          : t("office.stock.adjust.done", { count: body.lines.length }),
      );
    },
  });
  const change = (index: number, changes: Partial<Line>) =>
    setLines(lines.map((line, at) => (at === index ? { ...line, ...changes } : line)));

  const submit = () => {
    if (lines.length === 0) return setProblem(t("office.stock.error.noLines"));
    if (reason === "other" && !note.trim())
      return setProblem(t("office.stock.adjust.noteRequired"));
    const body = [];
    for (const line of lines) {
      const amount = readQuantity(line.amount, line.product.unit, "positive");
      if (amount === null) return setProblem(t("office.stock.error.quantity"));
      body.push({ productId: line.product.id, delta: line.way === "add" ? amount : -amount });
    }
    setProblem(undefined);
    save.mutate({ lines: body, reason, ...(note.trim() && { note: note.trim() }) });
  };

  return (
    <Dialog title={t("office.stock.adjust.title")} onClose={onClose} wide>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label={t("office.stock.adjust.reason")}>
          {(id) => (
            <Select
              id={id}
              value={reason}
              onChange={(event) => {
                const next = event.target.value as StockReason;
                setReason(next);
                // Lines not typed into yet follow the reason's usual direction.
                const nextWay: Way = ADDING.includes(next) ? "add" : "remove";
                setLines(lines.map((line) => (line.amount ? line : { ...line, way: nextWay })));
              }}
            >
              {STOCK_REASONS.map((each) => (
                <option key={each} value={each}>
                  {t(`office.stock.reason.${each}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <ItemFinder
          products={products}
          exclude={new Set(lines.map((line) => line.product.id))}
          autoFocus={!first}
          onPick={(product) => setLines([...lines, { product, way, amount: "" }])}
        />
        <LineList
          lines={lines.map((line) => line.product)}
          onRemove={(index) => setLines(lines.filter((_, at) => at !== index))}
          render={(product, index) => {
            const line = lines[index] as Line;
            return (
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("office.stock.adjust.way")}>
                  {(id) => (
                    <Select
                      id={id}
                      value={line.way}
                      onChange={(event) => change(index, { way: event.target.value as Way })}
                    >
                      <option value="remove">{t("office.stock.adjust.remove")}</option>
                      <option value="add">{t("office.stock.adjust.add")}</option>
                    </Select>
                  )}
                </Field>
                <QuantityInput
                  label={
                    product.unit
                      ? t("office.stock.quantityIn", { unit: product.unit })
                      : t("office.stock.adjust.amount")
                  }
                  autoFocus={index === lines.length - 1}
                  value={line.amount}
                  onChange={(amount) => change(index, { amount })}
                />
              </div>
            );
          }}
        />
        <Field
          label={
            reason === "other"
              ? t("office.stock.note")
              : t("office.optional", { label: t("office.stock.note") })
          }
        >
          {(id) => (
            <TextArea
              id={id}
              rows={2}
              maxLength={500}
              required={reason === "other"}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
        {problem && <Notice tone="error">{problem}</Notice>}
        <ErrorNotice error={save.error} />
        <FormButtons
          pending={save.isPending}
          onCancel={onClose}
          saveLabel={t("office.stock.adjust.save")}
        />
      </form>
    </Dialog>
  );
}

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { type Currency, parsePrice, priceInput } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { Product } from "../../lib/menu";
import { readQuantity } from "../../lib/stock";
import { Field, FormButtons, TextArea, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice, Notice } from "../../ui/layout";
import { ItemFinder } from "./ItemFinder";
import { LineList, QuantityInput, useStockSaved } from "./lines";

type Line = { product: Product; quantity: string; cost: string };

/** Goods received: items and quantities, a cost per line if known, the supplier and reference. */
export function ReceiveForm({
  products,
  first,
  currency,
  onClose,
  onDone,
}: {
  products: readonly Product[];
  first?: Product | undefined;
  currency: Currency;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [lines, setLines] = useState<Line[]>(
    first ? [{ product: first, quantity: "", cost: "" }] : [],
  );
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const saved = useStockSaved();
  const save = useMutation({
    mutationFn: (body: unknown) => post("/api/admin/stock/receive", body),
    onSuccess: async (_, body) => {
      await saved();
      const count = (body as { lines: unknown[] }).lines.length;
      onDone(
        count === 1 ? t("office.stock.receive.doneOne") : t("office.stock.receive.done", { count }),
      );
    },
  });
  const change = (index: number, changes: Partial<Line>) =>
    setLines(lines.map((line, at) => (at === index ? { ...line, ...changes } : line)));

  const submit = () => {
    if (lines.length === 0) return setProblem(t("office.stock.error.noLines"));
    const body = [];
    for (const line of lines) {
      const quantity = readQuantity(line.quantity, line.product.unit, "positive");
      if (quantity === null) return setProblem(t("office.stock.error.quantity"));
      const cost = line.cost.trim() === "" ? undefined : parsePrice(line.cost, currency);
      if (cost === null || (cost !== undefined && cost < 0))
        return setProblem(t("office.stock.error.costValue", { value: line.cost.trim() }));
      body.push({ productId: line.product.id, quantity, ...(cost !== undefined && { cost }) });
    }
    setProblem(undefined);
    save.mutate({
      lines: body,
      ...(supplier.trim() && { supplier: supplier.trim() }),
      ...(reference.trim() && { reference: reference.trim() }),
      ...(note.trim() && { note: note.trim() }),
    });
  };

  return (
    <Dialog title={t("office.stock.receive.title")} onClose={onClose} wide>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ItemFinder
          products={products}
          exclude={new Set(lines.map((line) => line.product.id))}
          autoFocus={!first}
          onPick={(product) => setLines([...lines, { product, quantity: "", cost: "" }])}
        />
        <LineList
          lines={lines.map((line) => line.product)}
          onRemove={(index) => setLines(lines.filter((_, at) => at !== index))}
          render={(product, index) => {
            const line = lines[index] as Line;
            return (
              <div className="grid grid-cols-2 gap-3">
                <QuantityInput
                  label={
                    product.unit
                      ? t("office.stock.quantityIn", { unit: product.unit })
                      : t("office.stock.quantity")
                  }
                  autoFocus={index === lines.length - 1}
                  value={line.quantity}
                  onChange={(quantity) => change(index, { quantity })}
                />
                <Field
                  label={`${
                    product.unit
                      ? t("office.stock.receive.costPer", { unit: product.unit })
                      : t("office.stock.receive.costEach")
                  } (${currency.symbol})`}
                >
                  {(id) => (
                    <TextInput
                      id={id}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder={product.cost === null ? "" : priceInput(product.cost, currency)}
                      value={line.cost}
                      onChange={(event) => change(index, { cost: event.target.value })}
                    />
                  )}
                </Field>
              </div>
            );
          }}
        />
        {lines.length > 0 && (
          <p className="text-sm text-quiet">{t("office.stock.receive.costHint")}</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("office.optional", { label: t("office.stock.supplier") })}>
            {(id) => (
              <TextInput
                id={id}
                maxLength={200}
                value={supplier}
                onChange={(event) => setSupplier(event.target.value)}
              />
            )}
          </Field>
          <Field label={t("office.optional", { label: t("office.stock.reference") })}>
            {(id) => (
              <TextInput
                id={id}
                maxLength={100}
                autoComplete="off"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
              />
            )}
          </Field>
        </div>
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
        <FormButtons
          pending={save.isPending}
          onCancel={onClose}
          saveLabel={t("office.stock.receive.save")}
        />
      </form>
    </Dialog>
  );
}

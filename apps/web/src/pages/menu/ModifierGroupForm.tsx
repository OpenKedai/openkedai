import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { parsePrice, priceInput } from "../../lib/format";
import { t } from "../../lib/i18n";
import { type MenuData, type ModifierGroup, menuQuery } from "../../lib/menu";
import { Button, Field, FormButtons, Select, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice, Notice } from "../../ui/layout";

type Row = { key: string; id?: string; name: string; price: string; per: "unit" | "line" };

let rowKeys = 0;
/** A key for a row on screen, so editing one row never remounts another. */
const rowKey = () => `row-${++rowKeys}`;

export function ModifierGroupForm({
  data,
  group,
  onClose,
  onDelete,
}: {
  data: MenuData;
  group: ModifierGroup | undefined;
  onClose: () => void;
  onDelete?: ((group: ModifierGroup) => void) | undefined;
}) {
  const [name, setName] = useState(group?.name ?? "");
  const [minSelect, setMinSelect] = useState(String(group?.minSelect ?? 0));
  const [maxSelect, setMaxSelect] = useState(String(group?.maxSelect ?? 1));
  const [rows, setRows] = useState<Row[]>(
    group?.modifiers.map((modifier) => ({
      key: rowKey(),
      id: modifier.id,
      name: modifier.name,
      price: priceInput(modifier.price, data.currency),
      per: modifier.per,
    })) ?? [{ key: rowKey(), name: "", price: "0.00", per: "unit" }],
  );
  const [problem, setProblem] = useState<string>();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (modifiers: { id?: string; name: string; price: number; per: "unit" | "line" }[]) =>
      post("/api/admin/modifier-groups", {
        ...(group && { id: group.id, sortOrder: group.sortOrder }),
        name,
        minSelect: Number(minSelect),
        maxSelect: Number(maxSelect),
        modifiers,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: menuQuery.queryKey });
      onClose();
    },
  });
  const update = (index: number, change: Partial<Row>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));

  return (
    <Dialog title={group ? group.name : t("office.menu.addGroup")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const modifiers = [];
          for (const row of rows.filter((r) => r.name.trim())) {
            const price = parsePrice(row.price, data.currency);
            if (price === null) return setProblem(t("office.menu.error.price"));
            modifiers.push({
              ...(row.id && { id: row.id }),
              name: row.name.trim(),
              price,
              per: row.per,
            });
          }
          setProblem(undefined);
          save.mutate(modifiers);
        }}
      >
        <Field label={t("office.menu.name")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("office.menu.minSelect")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                value={minSelect}
                onChange={(e) => setMinSelect(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("office.menu.maxSelect")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={1}
                value={maxSelect}
                onChange={(e) => setMaxSelect(e.target.value)}
              />
            )}
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">{t("office.menu.modifier")}</legend>
          {rows.map((row, index) => (
            <div
              key={row.key}
              className="grid grid-cols-[1fr_6rem_auto] gap-2 sm:grid-cols-[1fr_6rem_8rem_auto]"
            >
              <TextInput
                aria-label={t("office.menu.name")}
                value={row.name}
                onChange={(e) => update(index, { name: e.target.value })}
              />
              <TextInput
                aria-label={t("office.menu.price")}
                inputMode="decimal"
                value={row.price}
                onChange={(e) => update(index, { price: e.target.value })}
              />
              <Select
                aria-label={t("office.menu.per")}
                className="hidden sm:block"
                value={row.per}
                onChange={(e) => update(index, { per: e.target.value as Row["per"] })}
              >
                <option value="unit">{t("office.menu.per.unit")}</option>
                <option value="line">{t("office.menu.per.line")}</option>
              </Select>
              <Button
                variant="ghost"
                aria-label={t("office.remove")}
                onClick={() => setRows(rows.filter((_, i) => i !== index))}
              >
                ×
              </Button>
            </div>
          ))}
          <Button
            variant="ghost"
            onClick={() =>
              setRows([...rows, { key: rowKey(), name: "", price: "0.00", per: "unit" }])
            }
          >
            + {t("office.menu.addModifier")}
          </Button>
        </fieldset>
        {save.error ? (
          <ErrorNotice error={save.error} />
        ) : (
          problem && <Notice tone="error">{problem}</Notice>
        )}
        <FormButtons
          pending={save.isPending}
          onCancel={onClose}
          onDelete={group && onDelete && (() => onDelete(group))}
        />
      </form>
    </Dialog>
  );
}

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { t } from "../../lib/i18n";
import { type Station, stationsQuery } from "../../lib/kitchen";
import type { Category } from "../../lib/menu";
import { Checkbox, Field, FormButtons, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice } from "../../ui/layout";

export function StationForm({
  station,
  categories,
  onClose,
  onDelete,
}: {
  station: Station | undefined;
  categories: Category[];
  onClose: () => void;
  onDelete?: (() => void) | undefined;
}) {
  const [name, setName] = useState(station?.name ?? "");
  const [chosen, setChosen] = useState(new Set(station?.categoryIds ?? []));
  const [warn, setWarn] = useState(String(station?.warnMinutes ?? 10));
  const [late, setLate] = useState(String(station?.lateMinutes ?? 20));
  const [clearWhenPaid, setClearWhenPaid] = useState(station?.clearWhenPaid ?? false);
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      post("/api/admin/stations", {
        ...(station && { id: station.id, sortOrder: station.sortOrder }),
        name,
        categoryIds: categories.filter((c) => chosen.has(c.id)).map((c) => c.id),
        warnMinutes: Number(warn),
        lateMinutes: Number(late),
        clearWhenPaid,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: stationsQuery.queryKey });
      onClose();
    },
  });
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };
  const minutes = (value: string, set: (value: string) => void) => (id: string) => (
    <TextInput
      id={id}
      type="number"
      inputMode="numeric"
      required
      min={1}
      max={240}
      value={value}
      onChange={(e) => set(e.target.value)}
    />
  );

  return (
    <Dialog title={station ? station.name : t("office.kitchen.add")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("office.kitchen.name")} hint={t("office.kitchen.nameHint")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoFocus
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <fieldset>
          <legend className="text-sm font-medium text-label">
            {t("office.kitchen.categories")}
          </legend>
          <p className="mb-1 text-xs text-quiet">{t("office.kitchen.categoriesHint")}</p>
          {categories.map((category) => (
            <Checkbox
              key={category.id}
              label={category.name}
              checked={chosen.has(category.id)}
              onChange={(on) => toggle(category.id, on)}
            />
          ))}
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("office.kitchen.warn")}>{minutes(warn, setWarn)}</Field>
          <Field label={t("office.kitchen.late")}>{minutes(late, setLate)}</Field>
        </div>
        <div>
          <Checkbox
            label={t("office.kitchen.clearWhenPaid")}
            checked={clearWhenPaid}
            onChange={setClearWhenPaid}
          />
          <p className="text-xs text-quiet">{t("office.kitchen.clearWhenPaidHint")}</p>
        </div>
        <ErrorNotice error={save.error} />
        <FormButtons pending={save.isPending} onCancel={onClose} onDelete={onDelete} />
      </form>
    </Dialog>
  );
}

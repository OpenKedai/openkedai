import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { type Area, type DiningTable, type FloorData, floorQuery } from "../../lib/floor";
import { t } from "../../lib/i18n";
import { Field, FormButtons, Select, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice } from "../../ui/layout";

/** Saves, then reloads the floor plan and closes the form. */
function useSave(body: () => object, path: string, onClose: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => post(path, body()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: floorQuery.queryKey });
      onClose();
    },
  });
}

export function AreaForm({
  area,
  onClose,
  onDelete,
}: {
  area: Area | undefined;
  onClose: () => void;
  onDelete?: (() => void) | undefined;
}) {
  const [name, setName] = useState(area?.name ?? "");
  const [sortOrder, setSortOrder] = useState(String(area?.sortOrder ?? 0));
  const save = useSave(
    () => ({ ...(area && { id: area.id }), name, sortOrder: Number(sortOrder) || 0 }),
    "/api/admin/areas",
    onClose,
  );
  return (
    <Dialog title={area ? area.name : t("office.floor.addArea")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("office.floor.areaName")} hint={t("office.floor.areaHint")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoFocus
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("office.floor.sortOrder")}>
          {(id) => (
            <TextInput
              id={id}
              type="number"
              inputMode="numeric"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          )}
        </Field>
        <ErrorNotice error={save.error} />
        <FormButtons pending={save.isPending} onCancel={onClose} onDelete={onDelete} />
      </form>
    </Dialog>
  );
}

export function TableForm({
  data,
  table,
  areaId,
  onClose,
  onDelete,
}: {
  data: FloorData;
  table: DiningTable | undefined;
  /** The area a new table goes in. */
  areaId: string | null;
  onClose: () => void;
  onDelete?: (() => void) | undefined;
}) {
  const [name, setName] = useState(table?.name ?? "");
  const [area, setArea] = useState(table ? (table.areaId ?? "") : (areaId ?? ""));
  const [seats, setSeats] = useState(String(table?.seats ?? 4));
  const [sortOrder, setSortOrder] = useState(String(table?.sortOrder ?? 0));
  const save = useSave(
    () => ({
      ...(table && { id: table.id }),
      areaId: area || null,
      name,
      seats: Number(seats),
      sortOrder: Number(sortOrder) || 0,
    }),
    "/api/admin/tables",
    onClose,
  );
  return (
    <Dialog title={table ? table.name : t("office.floor.addTable")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t("office.floor.tableName")} hint={t("office.floor.tableHint")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoFocus
              maxLength={20}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("office.floor.area")}>
          {(id) => (
            <Select id={id} value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">{t("office.floor.noArea")}</option>
              {data.areas.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("office.floor.seats")} hint={t("office.floor.seatsHint")}>
          {(id) => (
            <TextInput
              id={id}
              type="number"
              inputMode="numeric"
              required
              min={1}
              max={99}
              value={seats}
              onChange={(e) => setSeats(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("office.floor.sortOrder")}>
          {(id) => (
            <TextInput
              id={id}
              type="number"
              inputMode="numeric"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          )}
        </Field>
        <ErrorNotice error={save.error} />
        <FormButtons pending={save.isPending} onCancel={onClose} onDelete={onDelete} />
      </form>
    </Dialog>
  );
}

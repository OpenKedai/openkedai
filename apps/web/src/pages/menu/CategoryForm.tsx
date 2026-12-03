import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { post } from "../../lib/api";
import { t } from "../../lib/i18n";
import { type Category, menuQuery } from "../../lib/menu";
import { Field, FormButtons, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice } from "../../ui/layout";

const COLORS = ["#F59E0B", "#EF4444", "#10B981", "#3B82F6", "#8B5CF6", "#EC4899", "#78716C"];

/** A category's name and colour. */
export function CategoryForm({
  category,
  onClose,
  onDelete,
}: {
  category: Category | undefined;
  onClose: () => void;
  onDelete: ((category: Category) => void) | undefined;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [color, setColor] = useState<string | null>(category?.color ?? (COLORS[0] as string));
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      post("/api/admin/categories", {
        ...(category && { id: category.id, sortOrder: category.sortOrder }),
        name,
        color,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: menuQuery.queryKey });
      onClose();
    },
  });
  return (
    <Dialog title={category ? category.name : t("office.menu.addCategory")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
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
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("office.menu.color")}</legend>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((swatch) => (
              <button
                key={swatch}
                type="button"
                aria-label={swatch}
                aria-pressed={color === swatch}
                onClick={() => setColor(swatch)}
                className={`size-9 rounded-full ring-offset-2 ${color === swatch ? "ring-2 ring-ink" : ""}`}
                style={{ background: swatch }}
              />
            ))}
          </div>
        </fieldset>
        <ErrorNotice error={save.error} />
        <FormButtons
          pending={save.isPending}
          onCancel={onClose}
          onDelete={category && onDelete && (() => onDelete(category))}
        />
      </form>
    </Dialog>
  );
}

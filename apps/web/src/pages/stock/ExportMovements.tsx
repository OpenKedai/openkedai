import { useState } from "react";
import { isoDate } from "../../lib/format";
import { t } from "../../lib/i18n";
import { Button, Field, TextInput } from "../../ui/controls";
import { Dialog } from "../../ui/layout";
import { linkButton } from "../Menu";

/** Every item's movements between two days, as a CSV file (`/api/admin/stock/movements.csv`). */
export function ExportMovements({ onClose }: { onClose: () => void }) {
  const today = new Date();
  const [from, setFrom] = useState(isoDate(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(isoDate(today));
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  return (
    <Dialog title={t("office.stock.movements.title")} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("office.stock.movements.hint")}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("office.stock.movements.from")}>
            {(id) => (
              <TextInput
                id={id}
                type="date"
                value={from}
                max={to}
                onChange={(event) => setFrom(event.target.value)}
              />
            )}
          </Field>
          <Field label={t("office.stock.movements.to")}>
            {(id) => (
              <TextInput
                id={id}
                type="date"
                value={to}
                min={from}
                onChange={(event) => setTo(event.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button onClick={onClose}>{t("office.cancel")}</Button>
          {valid && (
            <a
              download
              href={`/api/admin/stock/movements.csv?from=${from}&to=${to}`}
              className={linkButton}
            >
              {t("office.stock.movements.download")}
            </a>
          )}
        </div>
      </div>
    </Dialog>
  );
}

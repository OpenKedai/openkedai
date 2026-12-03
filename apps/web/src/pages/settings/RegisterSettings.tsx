import { t } from "../../lib/i18n";
import { Field, Select } from "../../ui/controls";
import { Card } from "../../ui/layout";
import type { RegisterMode, StaffRole } from "./outlet";

export type RegisterChoices = { registerMode: RegisterMode; openPriceRole: StaffRole };

/**
 * The kind of register (ADR 0038): a restaurant or café, or a shop that sells goods by barcode;
 * and who may type a price at the till (items priced at sale, custom amounts).
 */
export function RegisterSettings({
  value,
  onChange,
}: {
  value: RegisterChoices;
  onChange: (changes: Partial<RegisterChoices>) => void;
}) {
  return (
    <Card title={t("office.settings.register")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("office.settings.registerMode")}
          hint={t("office.settings.registerModeHint")}
        >
          {(id) => (
            <Select
              id={id}
              value={value.registerMode}
              onChange={(e) => onChange({ registerMode: e.target.value as RegisterMode })}
            >
              <option value="restaurant">{t("office.settings.registerMode.restaurant")}</option>
              <option value="retail">{t("office.settings.registerMode.retail")}</option>
            </Select>
          )}
        </Field>
        <Field
          label={t("office.settings.openPriceRole")}
          hint={t("office.settings.openPriceRoleHint")}
        >
          {(id) => (
            <Select
              id={id}
              value={value.openPriceRole}
              onChange={(e) => onChange({ openPriceRole: e.target.value as StaffRole })}
            >
              {(["cashier", "manager", "owner"] as const).map((role) => (
                <option key={role} value={role}>
                  {t(`office.settings.openPriceRole.${role}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Card>
  );
}

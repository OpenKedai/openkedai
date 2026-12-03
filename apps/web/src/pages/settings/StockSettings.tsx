import { useHubFeature } from "../../lib/hub";
import { t } from "../../lib/i18n";
import { Checkbox, Field, Select } from "../../ui/controls";
import { Card } from "../../ui/layout";
import type { StaffRole } from "./outlet";

export type StockChoices = { warnOutOfStock: boolean; stockRole: StaffRole };

/**
 * Stock (ADR 0040): whether the till warns when an item out of stock is sold (never blocking
 * the sale), and who may receive, adjust and count. Only an owner changes the role, so a
 * manager can't hand stock back to managers.
 */
export function StockSettings({
  value,
  owner,
  onChange,
}: {
  value: StockChoices;
  owner: boolean;
  onChange: (changes: Partial<StockChoices>) => void;
}) {
  if (!useHubFeature("stock")) return null;
  return (
    <Card title={t("office.settings.stock")}>
      <div className="space-y-4">
        <div>
          <Checkbox
            label={t("office.settings.warnOutOfStock")}
            checked={value.warnOutOfStock}
            onChange={(warnOutOfStock) => onChange({ warnOutOfStock })}
          />
          <p className="pl-7 text-sm text-quiet">{t("office.settings.warnOutOfStockHint")}</p>
        </div>
        <div className="sm:max-w-[50%]">
          <Field
            label={t("office.settings.stockRole")}
            hint={owner ? t("office.settings.stockRoleHint") : t("office.settings.stockRoleOwner")}
          >
            {(id) => (
              <Select
                id={id}
                value={value.stockRole}
                disabled={!owner}
                onChange={(e) => onChange({ stockRole: e.target.value as StaffRole })}
              >
                {(["cashier", "manager", "owner"] as const).map((role) => (
                  <option key={role} value={role}>
                    {t(`office.settings.stockRole.${role}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      </div>
    </Card>
  );
}

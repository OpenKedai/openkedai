import { MEASURE_UNITS, type MeasureUnit } from "@openkedai/core";
import { t } from "../../lib/i18n";
import { Field, Select, TextInput } from "../../ui/controls";

/** How an item is sold (ADR 0039): by the piece, or by weight or length in one unit. */
export function SoldByField({
  unit,
  onChange,
}: {
  unit: MeasureUnit | null;
  onChange: (unit: MeasureUnit | null) => void;
}) {
  return (
    <Field
      label={t("office.product.soldBy")}
      hint={unit ? t("office.product.soldByHint") : undefined}
    >
      {(id) => (
        <Select
          id={id}
          value={unit ?? ""}
          onChange={(e) => onChange((e.target.value || null) as MeasureUnit | null)}
        >
          <option value="">{t("office.product.piece")}</option>
          {MEASURE_UNITS.map((each) => (
            <option key={each} value={each}>
              {t(`office.product.${each}`)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/**
 * The tare (typed in the item's unit, as the scale shows it: 0.015 kg) and the scale's item
 * code. The tare only shows for an item sold by weight or length; a price label can name an
 * item sold by the piece, so the scale code always shows.
 */
export function ScaleFields({
  unit,
  tare,
  scaleCode,
  tareError,
  scaleCodeError,
  onTare,
  onScaleCode,
}: {
  unit: MeasureUnit | null;
  tare: string;
  scaleCode: string;
  tareError?: string | undefined;
  scaleCodeError?: string | undefined;
  onTare: (text: string) => void;
  onScaleCode: (text: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {unit && (
        <Field
          label={t("office.product.tare", { unit })}
          hint={t("office.product.tareHelp", { unit })}
          error={tareError}
        >
          {(id) => (
            <TextInput
              id={id}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.015"
              value={tare}
              onChange={(e) => onTare(e.target.value)}
            />
          )}
        </Field>
      )}
      <Field
        label={t("office.product.scaleCode")}
        hint={t("office.product.scaleCodeHelp")}
        error={scaleCodeError}
      >
        {(id) => (
          <TextInput
            id={id}
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={scaleCode}
            onChange={(e) => onScaleCode(e.target.value.replace(/\D/g, ""))}
          />
        )}
      </Field>
    </div>
  );
}

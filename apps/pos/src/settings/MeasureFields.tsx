import { MEASURE_UNITS, type MeasureUnit } from "@openkedai/core";
import { View } from "react-native";
import type { MeasureForm } from "../pos/product-measure";
import { usePos } from "../state/pos-provider";
import { Field, Segmented, useShared } from "../ui/components";
import { Text } from "../ui/text";

type SoldBy = MeasureUnit | "piece";

/** The product form's "Sold by" (ADR 0039): by the piece, the kilogram, the litre or the metre. */
export function SoldByField({
  unit,
  onChange,
}: {
  unit: MeasureUnit | null;
  onChange: (unit: MeasureUnit | null) => void;
}) {
  const shared = useShared();
  const { t } = usePos();
  return (
    <View style={shared.field}>
      <Text style={shared.label}>{t("product.soldBy")}</Text>
      <Segmented<SoldBy>
        options={(["piece", ...MEASURE_UNITS] as const).map((value) => ({
          value,
          label: t(`unit.${value}`),
        }))}
        value={unit ?? "piece"}
        onChange={(value) => onChange(value === "piece" ? null : value)}
        testID="product-sold-by"
      />
    </View>
  );
}

/** Tare (only for an item sold by weight or length) and the scale's item code. */
export function MeasureFields({
  form,
  onChange,
  tareError,
  scaleCodeError,
}: {
  form: MeasureForm;
  onChange: (form: MeasureForm) => void;
  tareError: string | null;
  scaleCodeError: string | null;
}) {
  const shared = useShared();
  const { t } = usePos();
  return (
    <>
      {form.unit ? (
        <View style={shared.field}>
          <Field
            label={t("product.tare", { unit: form.unit })}
            value={form.tare}
            onChangeText={(tare) => onChange({ ...form, tare })}
            keyboardType="decimal-pad"
            placeholder="0.000"
            error={tareError}
            testID="product-tare"
          />
          <Text style={shared.subtitle}>{t("product.tareHelp")}</Text>
        </View>
      ) : null}
      <View style={shared.field}>
        <Field
          label={t("product.scaleCode")}
          value={form.scaleCode}
          onChangeText={(scaleCode) => onChange({ ...form, scaleCode })}
          keyboardType="number-pad"
          maxLength={6}
          error={scaleCodeError}
          testID="product-scale-code"
        />
        <Text style={shared.subtitle}>{t("product.scaleCodeHelp")}</Text>
      </View>
    </>
  );
}

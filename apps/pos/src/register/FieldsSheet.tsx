import { localize, type Order, type OrderField } from "@openkedai/core";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Sheet, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";

type Props = {
  visible: boolean;
  order: Order | null;
  /** The fields that apply to the order's channel. */
  fields: readonly OrderField[];
  onClose: () => void;
  onSave: (values: { field: OrderField; value: string }[]) => Promise<void>;
};

/** Extra details for an order from the hub's plugins (ADR 0018), e.g. a car plate or a pager number. */
export function FieldsSheet({ visible, order, fields, onClose, onSave }: Props) {
  const shared = useShared();
  const { t, locale } = useReadyPos();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const language = locale;

  useEffect(() => {
    if (!visible) return;
    setValues(
      Object.fromEntries((order?.fields ?? []).map((field) => [field.fieldId, field.value])),
    );
    setError(null);
  }, [visible, order]);

  async function save() {
    try {
      await onSave(fields.map((field) => ({ field, value: values[field.id] ?? "" })));
    } catch (caught) {
      const failed = (caught as { field?: OrderField; problem?: string }).field;
      const problem = (caught as { problem?: string }).problem;
      setError(
        failed && problem
          ? t(problem === "tooLong" ? "fields.error.tooLong" : "fields.error.invalid", {
              label: localize(failed.label, language),
            })
          : t("common.error", { message: String(caught) }),
      );
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text style={shared.title}>{t("fields.title")}</Text>
      <View style={styles.fields}>
        {fields.map((field) => {
          const label = localize(field.label, language);
          return (
            <Field
              key={field.id}
              label={field.required ? t("fields.required", { label }) : label}
              value={values[field.id] ?? ""}
              onChangeText={(text) => setValues((current) => ({ ...current, [field.id]: text }))}
              maxLength={field.maxLength}
              keyboardType={
                field.type === "number"
                  ? "number-pad"
                  : field.type === "phone"
                    ? "phone-pad"
                    : "default"
              }
              autoCapitalize={field.type === "text" ? "characters" : "none"}
              testID={`field-${field.id}`}
            />
          );
        })}
      </View>
      {error ? <Text style={shared.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.flex}
        />
        <Button label={t("fields.save")} onPress={save} style={styles.flex} testID="fields-save" />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fields: { gap: space.md },
  actions: { flexDirection: "row", gap: space.md },
  flex: { flex: 1 },
});

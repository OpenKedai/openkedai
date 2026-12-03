import { formatStock } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { readStockInput, stockInputText } from "../pos/stock-input";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Sheet, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";

/**
 * A count typed for one item (ADR 0040): from its history (saved at once as a count) or in a
 * stock take (kept in the take until it's finished). `onSave` gets thousandths.
 */
export function CountSheet({
  product,
  title,
  initial,
  expected,
  saveLabel,
  onSave,
  onClose,
}: {
  product: Product | null;
  title: string;
  /** What the field starts with (a stock take's count so far), or null for empty. */
  initial: number | null;
  /** What's on hand now, shown under the field. */
  expected: number | null;
  saveLabel: string;
  onSave: (counted: number) => Promise<void>;
  onClose: () => void;
}) {
  const shared = useShared();
  const { t } = useReadyPos();
  const [text, setText] = useState(initial !== null ? stockInputText(initial) : "");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!product) return null;
  const value = readStockInput(text, product.unit, "zeroOrMore");

  const save = async () => {
    setTried(true);
    if (value === null) return;
    setBusy(true);
    try {
      await onSave(value);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{title}</Text>
      <Field
        label={
          product.unit
            ? t("stock.count.counted", { unit: product.unit })
            : t("stock.count.countedPieces")
        }
        value={text}
        onChangeText={setText}
        keyboardType="decimal-pad"
        autoFocus
        returnKeyType="done"
        onSubmitEditing={save}
        error={tried && value === null ? t("stock.count.error") : error}
        testID="stock-count-value"
      />
      {expected !== null ? (
        <Text style={shared.subtitle}>
          {t("stock.onHandValue", { quantity: formatStock(expected, product.unit) })}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={saveLabel}
          onPress={save}
          disabled={busy}
          style={styles.action}
          testID="stock-count-save"
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});

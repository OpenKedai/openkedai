import { formatQuantity } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { type ScaleEntry, type ScaleSource, weightFromScale } from "../pos/scale";
import { readWeight, weighedAmount } from "../pos/weight";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Sheet, SheetScrollView, ToggleRow, useShared } from "../ui/components";
import { haptic } from "../ui/haptics";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { productPriceText, weightProblem } from "./weight-text";

export type Weighed = { quantity: number; tare?: number };

/**
 * The weight of an item sold by weight or length (ADR 0039): typed in the item's unit (a comma
 * works as the point), less the container when weighed in it, with the amount as core charges
 * it. "Read the scale" shows only when a scale is connected (`source`); none is today.
 */
export function WeightSheet({
  product,
  source,
  onClose,
  onAdd,
}: {
  product: Product | null;
  source?: ScaleSource;
  onClose: () => void;
  onAdd: (product: Product, weighed: Weighed) => void;
}) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, unitPrice } = useReadyPos();
  const [text, setText] = useState("");
  const [gross, setGross] = useState(false);
  const [read, setRead] = useState<ScaleEntry | null>(null);

  // Start afresh for each item; an item with a container starts weighed in it.
  useEffect(() => {
    setText("");
    setRead(null);
    setGross((product?.tare ?? 0) > 0);
  }, [product]);

  if (!product?.unit) return null;
  const unit = product.unit;
  const tare = product.tare;
  const entry: ScaleEntry = read ?? readWeight(text, { tare, gross });
  const amount = entry.ok ? weighedAmount(product, entry.quantity, []) : null;
  // Nothing typed yet isn't an error.
  const problem = !entry.ok && entry.reason === "empty" ? null : weightProblem(t, entry, unit);

  const add = () => {
    if (!entry.ok) return;
    haptic.tick();
    onAdd(product, { quantity: entry.quantity, ...(gross && tare > 0 && { tare }) });
  };

  const readScale = async () => {
    if (!source) return;
    const reading = weightFromScale(await source.read(), product, gross);
    setRead(reading);
    if (reading.ok) setText(formatQuantity(reading.quantity));
  };

  return (
    <Sheet visible onClose={onClose}>
      <View style={styles.head}>
        <Text style={shared.title}>{product.name}</Text>
        <Text style={styles.price}>{productPriceText(product, money, unitPrice)}</Text>
      </View>
      <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Field
          label={t(`weigh.quantity.${unit}`)}
          value={text}
          onChangeText={(next) => {
            setText(next);
            setRead(null);
          }}
          keyboardType="decimal-pad"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={add}
          error={problem}
          testID="weight-amount"
        />
        {tare > 0 ? (
          <ToggleRow
            label={t("weigh.withContainer", { tare: formatQuantity(tare, unit) })}
            value={gross}
            onChange={(on) => {
              setGross(on);
              setRead(null);
            }}
            testID="weight-gross"
          />
        ) : null}
        {entry.ok && gross && tare > 0 ? (
          <Text style={styles.net}>{`= ${formatQuantity(entry.quantity, unit)}`}</Text>
        ) : null}
        {source ? (
          <Button
            label={t("weigh.readScale")}
            variant="secondary"
            onPress={() => void readScale()}
            testID="weight-read-scale"
          />
        ) : null}
      </SheetScrollView>
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={amount === null ? t("weigh.enter") : t("weigh.add", { amount: money(amount) })}
          disabled={amount === null}
          onPress={add}
          style={styles.action}
          testID="weight-add"
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  head: { gap: space.xs },
  price: { fontSize: font.body, color: c.textMuted, fontVariant: ["tabular-nums"] },
  body: { gap: space.md, paddingBottom: space.md },
  net: { fontSize: font.body, color: c.textMuted, fontVariant: ["tabular-nums"] },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
}));

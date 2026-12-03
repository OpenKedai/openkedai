import { formatQuantity, lineAmount, sen } from "@openkedai/core";
import type { Catalog, Modifier, Product } from "@openkedai/db";
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { ItemChoice } from "../pos/orders";
import { toOrderModifiers } from "../pos/orders";
import { weighedAmount } from "../pos/weight";
import { usePos } from "../state/pos-provider";
import { Button, Chip, Field, Sheet, SheetScrollView, useShared } from "../ui/components";
import { haptic } from "../ui/haptics";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { Stepper } from "./Stepper";
import type { Weighed } from "./WeightSheet";

type Props = {
  product: Product | null;
  catalog: Catalog;
  /** An item sold by weight (ADR 0039): its weight, from the weight sheet; no quantity stepper. */
  weighed?: Weighed | null;
  /** Where the stepper starts: a quantity typed or set before the tap ("3*", the Qty pad). */
  initialQuantity?: number;
  onClose: () => void;
  onAdd: (choice: ItemChoice) => void;
};

/** Choose modifiers, quantity and a note for an item before adding it. */
export function ItemSheet({
  product,
  catalog,
  weighed,
  initialQuantity = 1,
  onClose,
  onAdd,
}: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money } = usePos();
  const groups = product
    ? product.modifierGroupIds.flatMap((id) =>
        catalog.modifierGroups.filter((group) => group.id === id),
      )
    : [];
  const [selected, setSelected] = useState<Record<string, Modifier[]>>({});
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");

  // Reset for each product, picking the first option of required single-choice groups.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the product changes
  useEffect(() => {
    setQuantity(initialQuantity);
    setNote("");
    setSelected(
      Object.fromEntries(
        groups.map((group) => [
          group.id,
          group.minSelect >= 1 && group.maxSelect === 1 && group.modifiers[0]
            ? [group.modifiers[0]]
            : [],
        ]),
      ),
    );
  }, [product?.id]);

  if (!product) return null;

  function toggle(groupId: string, modifier: Modifier, maxSelect: number) {
    setSelected((current) => {
      const chosen = current[groupId] ?? [];
      const isChosen = chosen.some((m) => m.id === modifier.id);
      if (isChosen) return { ...current, [groupId]: chosen.filter((m) => m.id !== modifier.id) };
      if (maxSelect === 1) return { ...current, [groupId]: [modifier] };
      if (chosen.length >= maxSelect) return current;
      return { ...current, [groupId]: [...chosen, modifier] };
    });
  }

  const modifiers = groups.flatMap((group) => selected[group.id] ?? []);
  const complete = groups.every((group) => (selected[group.id]?.length ?? 0) >= group.minSelect);
  const measured = product.unit && weighed ? weighed : null;
  const amount = measured
    ? weighedAmount(product, measured.quantity, modifiers)
    : lineAmount({
        id: product.id,
        unitPrice: sen(product.price),
        quantity,
        modifiers: toOrderModifiers(modifiers),
        taxCode: product.taxCode,
      });

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{product.name}</Text>
      <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {groups.map((group) => (
          <View key={group.id} style={styles.group}>
            <Text style={shared.label}>
              {group.name} ·{" "}
              {group.minSelect > 0
                ? t("item.required", { count: group.minSelect })
                : t("item.upTo", { count: group.maxSelect })}
            </Text>
            <View style={styles.options}>
              {group.modifiers.map((modifier) => (
                <Chip
                  key={modifier.id}
                  label={
                    modifier.price === 0
                      ? modifier.name
                      : `${modifier.name} ${modifier.price > 0 ? "+" : ""}${money(sen(modifier.price))}`
                  }
                  selected={(selected[group.id] ?? []).some((m) => m.id === modifier.id)}
                  onPress={() => toggle(group.id, modifier, group.maxSelect)}
                />
              ))}
            </View>
          </View>
        ))}
        {measured && product.unit ? (
          <View style={styles.group}>
            <Text style={shared.label}>{t(`weigh.quantity.${product.unit}`)}</Text>
            <Text style={styles.measure}>{formatQuantity(measured.quantity, product.unit)}</Text>
          </View>
        ) : (
          <View style={styles.group}>
            <Text style={shared.label}>{t("item.quantity")}</Text>
            <Stepper value={quantity} onChange={setQuantity} />
          </View>
        )}
        <Field label={t("item.note")} value={note} onChangeText={setNote} />
      </SheetScrollView>
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={t("item.add", { amount: money(amount) })}
          disabled={!complete}
          onPress={() => {
            haptic.tick();
            onAdd({ product, modifiers, note, ...(measured ?? { quantity }) });
          }}
          style={styles.action}
          testID="item-add"
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  body: { gap: space.lg, paddingBottom: space.md },
  group: { gap: space.sm },
  measure: { fontSize: font.large, color: c.text, fontVariant: ["tabular-nums"] },
  options: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
}));

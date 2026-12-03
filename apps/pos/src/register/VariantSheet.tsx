import { formatStock } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { View } from "react-native";
import { variantChoices } from "../pos/variants";
import { usePos } from "../state/pos-provider";
import { useLevels } from "../state/use-levels";
import { StockBadge } from "../stock/StockBadge";
import { Button, Sheet, SheetScrollView, useShared } from "../ui/components";
import { ANDROID, Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { productPriceText } from "./weight-text";

/**
 * A parent's variants to choose from (ADR 0040): label, price and, where tracked, on hand. The
 * chosen variant goes on as a tap on it would (added, weighed, priced, or shown in a price check).
 */
export function VariantSheet({
  parent,
  onPick,
  onClose,
}: {
  parent: Product | null;
  onPick: (variant: Product) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, unitPrice, productIndex } = usePos();
  const groups = productIndex?.variants ?? new Map<string, Product[]>();
  const variants = parent ? (groups.get(parent.id) ?? []) : null;
  const levels = useLevels(variants);
  const choices = parent ? variantChoices(parent, groups, levels) : [];
  return (
    <Sheet visible={parent !== null} onClose={onClose}>
      <Text style={shared.title}>{parent ? t("variants.choose", { name: parent.name }) : ""}</Text>
      <SheetScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {choices.map(({ product, label, onHand }) => (
          <Tap
            key={product.id}
            dim={false}
            accessibilityRole="button"
            onPress={() => onPick(product)}
            testID={`variant-${label}`}
            style={({ pressed }) => [styles.row, pressed && !ANDROID && styles.pressed]}
          >
            <View style={styles.main}>
              <Text style={styles.label}>{label}</Text>
              {onHand !== null ? (
                <View style={styles.stock}>
                  <Text style={styles.onHand}>
                    {t("variants.onHand", { quantity: formatStock(onHand, product.unit) })}
                  </Text>
                  <StockBadge onHand={onHand} product={product} />
                </View>
              ) : null}
            </View>
            <Text style={styles.price}>{productPriceText(product, money, unitPrice)}</Text>
          </Tap>
        ))}
      </SheetScrollView>
      <Button label={t("common.close")} variant="ghost" onPress={onClose} testID="variant-close" />
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  list: { gap: space.sm, paddingBottom: space.sm },
  row: {
    minHeight: touch + space.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  pressed: { backgroundColor: c.primarySoft },
  main: { flex: 1, gap: 2 },
  label: { fontSize: font.large, fontWeight: "600", color: c.text },
  stock: { flexDirection: "row", alignItems: "center", gap: space.sm },
  onHand: { fontSize: font.small, color: c.textMuted, fontVariant: ["tabular-nums"] },
  price: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
}));

import { formatStock } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { FlatList, View } from "react-native";
import { usePos } from "../state/pos-provider";
import { useLevels } from "../state/use-levels";
import { StockBadge } from "../stock/StockBadge";
import { ANDROID, Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { productPriceText } from "./weight-text";

/** Search results (up to 50), one row each: name, its SKU or first barcode, and price. */
export function SearchResults({
  query,
  results,
  onPick,
  bottomInset = 0,
}: {
  query: string;
  results: Product[];
  onPick: (product: Product) => void;
  bottomInset?: number;
}) {
  const styles = useStyles();
  const { t, money, unitPrice } = usePos();
  // On hand for tracked items (ADR 0040), when this till shows stock.
  const levels = useLevels(results);
  return (
    <FlatList
      data={results}
      keyExtractor={(product) => product.id}
      keyboardShouldPersistTaps="handled"
      // Dragging the results puts the keyboard away; on iOS the last ones scroll above it.
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={[styles.list, { paddingBottom: space.md + bottomInset }]}
      ListEmptyComponent={
        <Text style={styles.empty} testID="search-empty">
          {t("register.noResults", { query: query.trim() })}
        </Text>
      }
      renderItem={({ item }) => {
        const code = item.sku ?? item.barcodes[0];
        const onHand = item.trackStock ? levels?.get(item.id) : undefined;
        return (
          <Tap
            dim={false}
            accessibilityRole="button"
            onPress={() => onPick(item)}
            style={({ pressed }) => [styles.row, pressed && !ANDROID && styles.pressed]}
            testID={`result-${item.name}`}
          >
            <View style={styles.main}>
              <Text style={styles.name} numberOfLines={2}>
                {item.name}
              </Text>
              {code ? (
                <Text style={styles.code} numberOfLines={1}>
                  {code}
                </Text>
              ) : null}
              {onHand !== undefined ? (
                <View style={styles.stock}>
                  <Text style={styles.code} testID={`result-stock-${item.name}`}>
                    {t("stock.inStock", { quantity: formatStock(onHand, item.unit) })}
                  </Text>
                  <StockBadge onHand={onHand} product={item} />
                </View>
              ) : null}
            </View>
            <Text style={styles.price}>
              {item.openPrice && item.price === 0
                ? t("product.openPrice")
                : productPriceText(item, money, unitPrice)}
            </Text>
          </Tap>
        );
      }}
    />
  );
}

const useStyles = makeStyles((c) => ({
  list: { padding: space.md, gap: space.sm },
  row: {
    minHeight: touch + space.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  pressed: { backgroundColor: c.primarySoft },
  main: { flex: 1, gap: 2 },
  stock: { flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
  code: { fontSize: font.small, color: c.textMuted, fontVariant: ["tabular-nums"] },
  price: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  empty: { fontSize: font.body, color: c.textMuted, paddingVertical: space.sm },
}));

import type { Catalog, Product } from "@openkedai/db";
import { useState } from "react";
import { FlatList, ScrollView, View } from "react-native";
import { gridEntries } from "../pos/variants";
import { usePos } from "../state/pos-provider";
import { useLevels } from "../state/use-levels";
import { StockBadge } from "../stock/StockBadge";
import { Chip } from "../ui/components";
import { ANDROID, Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touchSmall } from "../ui/theme";
import { makeStyles, useColors } from "../ui/use-theme";
import { SearchIcon } from "./SearchBar";
import { productPriceText } from "./weight-text";

const TILE_MIN_WIDTH = 150;
/** From this grid width (a 15" all-in-one), tiles and their text grow instead of adding columns. */
const BIG_GRID = 1100;
const BIG_TILE_MIN_WIDTH = 200;

export function ProductGrid({
  catalog,
  onPick,
  bottomInset = 0,
  onSearch,
}: {
  catalog: Catalog;
  onPick: (product: Product) => void;
  /** Room after the last row when the grid reaches the bottom edge (the home indicator). */
  bottomInset?: number;
  /** The restaurant register's way into the search, before the categories. */
  onSearch?: () => void;
}) {
  const styles = useStyles();
  const c = useColors();
  const { t, money, unitPrice, productIndex } = usePos();
  // Variants (ADR 0040): a parent is one tile that opens them; the variants aren't tiles.
  const variants = productIndex?.variants;
  const levels = useLevels(catalog.products);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const big = width >= BIG_GRID;
  const columns = Math.max(2, Math.floor(width / (big ? BIG_TILE_MIN_WIDTH : TILE_MIN_WIDTH)));
  const entries = variants ? gridEntries(catalog.products, variants) : catalog.products;
  const products = categoryId ? entries.filter((p) => p.categoryId === categoryId) : entries;
  const colorOf = new Map(catalog.categories.map((c) => [c.id, c.color]));

  return (
    <View style={styles.container} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.categoryBar}
        contentContainerStyle={styles.categories}
        keyboardShouldPersistTaps="handled"
      >
        {onSearch ? (
          <Tap
            accessibilityRole="button"
            accessibilityLabel={t("register.search")}
            onPress={onSearch}
            style={styles.search}
            testID="register-search-open"
          >
            <SearchIcon color={c.text} />
          </Tap>
        ) : null}
        <Chip
          label={t("register.allItems")}
          selected={categoryId === null}
          onPress={() => setCategoryId(null)}
        />
        {catalog.categories.map((category) => (
          <Chip
            key={category.id}
            label={category.name}
            selected={categoryId === category.id}
            onPress={() => setCategoryId(category.id)}
          />
        ))}
      </ScrollView>
      {width > 0 ? (
        <FlatList
          key={columns}
          data={products}
          numColumns={columns}
          keyExtractor={(product) => product.id}
          // One tap adds an item even while the table-number keyboard is up.
          keyboardShouldPersistTaps="handled"
          // The search's keyboard stays up after a tap (for keyboard scanners): dragging the items
          // puts it away, and on iOS the last rows scroll above it.
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          // Thousands of items in a shop (ADR 0038): render a screenful and a little more.
          initialNumToRender={columns * 6}
          maxToRenderPerBatch={columns * 4}
          windowSize={5}
          contentContainerStyle={[styles.grid, { paddingBottom: space.md + bottomInset }]}
          columnWrapperStyle={styles.gridRow}
          ListEmptyComponent={<Text style={styles.empty}>{t("register.noItems")}</Text>}
          renderItem={({ item }) => {
            const group = variants?.get(item.id);
            const onHand = item.trackStock ? levels?.get(item.id) : undefined;
            return (
              <Tap
                dim={false}
                accessibilityRole="button"
                testID={`product-${item.name}`}
                onPress={() => onPick(item)}
                style={({ pressed }) => [
                  styles.tile,
                  big && styles.tileBig,
                  { flexBasis: `${100 / columns - 2}%` },
                  pressed && !ANDROID && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.stripe,
                    { backgroundColor: colorOf.get(item.categoryId ?? "") ?? c.border },
                  ]}
                />
                <Text style={[styles.name, big && styles.textBig]} numberOfLines={2}>
                  {item.name}
                </Text>
                <View style={styles.foot}>
                  <Text style={[styles.price, big && styles.textBig]}>
                    {/* Priced at the till with no suggestion: say so rather than RM0.00. */}
                    {group
                      ? t("variants.count", { count: group.length })
                      : item.openPrice && item.price === 0
                        ? t("product.openPrice")
                        : productPriceText(item, money, unitPrice)}
                  </Text>
                  {onHand !== undefined && !group ? (
                    <StockBadge
                      onHand={onHand}
                      product={item}
                      testID={`stock-badge-${item.name}`}
                    />
                  ) : null}
                </View>
              </Tap>
            );
          }}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1 },
  categoryBar: { flexGrow: 0, flexShrink: 0 },
  search: {
    minHeight: touchSmall,
    minWidth: touchSmall,
    paddingLeft: space.md,
    paddingRight: space.xs,
    borderRadius: touchSmall / 2,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  categories: {
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    alignItems: "center",
  },
  grid: { padding: space.md, gap: space.md },
  gridRow: { gap: space.md },
  tile: {
    minHeight: 96,
    flexGrow: 0,
    backgroundColor: c.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    padding: space.md,
    paddingTop: space.md + 4,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  stripe: { position: "absolute", top: 0, left: 0, right: 0, height: 4 },
  tileBig: { minHeight: 120 },
  textBig: { fontSize: font.large },
  pressed: { backgroundColor: c.primarySoft },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
  empty: { fontSize: font.body, color: c.textMuted, paddingVertical: space.sm },
  price: { fontSize: font.body, color: c.textMuted, fontVariant: ["tabular-nums"] },
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.xs },
}));

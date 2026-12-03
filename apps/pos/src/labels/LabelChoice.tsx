import type { Catalog, Product } from "@openkedai/db";
import { INTL_TAGS } from "@openkedai/i18n";
import { View } from "react-native";
import { lookupScan } from "../pos/scan";
import { searchProducts } from "../pos/search";
import { SearchBar } from "../register/SearchBar";
import { useRegisterKeys } from "../register/use-key-scanner";
import { productPriceText } from "../register/weight-text";
import { useReadyPos } from "../state/pos-provider";
import { Chip, Segmented } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export type LabelMode = "item" | "category" | "changed";

/**
 * What the labels screen prints: one item (searched or scanned, with a keyboard scanner too), a
 * category, or the items changed since this device last printed labels.
 */
export function LabelChoice({
  catalog,
  mode,
  onMode,
  item,
  onItem,
  query,
  onQuery,
  categoryId,
  onCategory,
  changed,
}: {
  catalog: Catalog;
  mode: LabelMode;
  onMode: (mode: LabelMode) => void;
  item: Product | null;
  onItem: (product: Product | null) => void;
  query: string;
  onQuery: (query: string | ((current: string) => string)) => void;
  categoryId: string | null;
  onCategory: (id: string) => void;
  changed: { since: string | null; products: Product[] } | null;
}) {
  const styles = useStyles();
  const { t, money, unitPrice, productIndex, register, locale } = useReadyPos();
  const results = productIndex && query.trim() !== "" ? searchProducts(productIndex, query) : [];

  const found = (code: string) => {
    if (!productIndex) return;
    const lookup = lookupScan(productIndex, code, register.scaleRules);
    if (lookup.kind === "product" || lookup.kind === "scale") {
      onItem(lookup.product);
      onQuery("");
    }
  };

  useRegisterKeys({
    active: mode === "item",
    onScan: found,
    onTyped: (text) => onQuery((current) => current + text),
  });

  const time = (iso: string) =>
    new Date(iso).toLocaleString(INTL_TAGS[locale], { dateStyle: "medium", timeStyle: "short" });

  return (
    <View style={styles.choice}>
      <Segmented
        options={[
          { value: "item" as const, label: t("labels.item") },
          { value: "category" as const, label: t("labels.category") },
          { value: "changed" as const, label: t("labels.changed") },
        ]}
        value={mode}
        onChange={onMode}
        fit="labels"
        testID="labels-mode"
      />
      {mode === "item" ? (
        <View style={styles.item}>
          <View style={styles.search}>
            <SearchBar query={query} onQuery={onQuery} onSubmit={() => found(query.trim())} />
          </View>
          {item && query.trim() === "" ? (
            <View style={styles.chosen} testID="labels-item">
              <Text style={styles.chosenName}>{item.name}</Text>
              <Text style={styles.chosenPrice}>{productPriceText(item, money, unitPrice)}</Text>
            </View>
          ) : null}
          {!item && query.trim() === "" ? (
            <Text style={styles.hint}>{t("labels.pickItem")}</Text>
          ) : null}
          {results.slice(0, 8).map((product) => (
            <Tap
              key={product.id}
              accessibilityRole="button"
              onPress={() => {
                onItem(product);
                onQuery("");
              }}
              style={styles.result}
              testID={`labels-result-${product.name}`}
            >
              <Text style={styles.resultName}>{product.name}</Text>
              <Text style={styles.resultPrice}>{productPriceText(product, money, unitPrice)}</Text>
            </Tap>
          ))}
        </View>
      ) : null}
      {mode === "category" ? (
        <View style={styles.chips}>
          {catalog.categories.map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              selected={category.id === categoryId}
              onPress={() => onCategory(category.id)}
            />
          ))}
        </View>
      ) : null}
      {mode === "changed" && changed ? (
        <Text style={styles.hint} testID="labels-changed">
          {changed.since
            ? t("labels.changedSince", {
                count: changed.products.length,
                time: time(changed.since),
              })
            : t("labels.neverPrinted", { count: changed.products.length })}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  choice: { gap: space.md },
  item: { gap: space.sm },
  // The search bar brings its own side padding for the register: take it back here.
  search: { marginHorizontal: -space.md, marginTop: -space.sm },
  hint: { fontSize: font.body, color: c.textMuted },
  chosen: {
    gap: space.xs,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.primary,
    backgroundColor: c.primarySoft,
  },
  chosenName: { fontSize: font.large, fontWeight: "700", color: c.text },
  chosenPrice: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  result: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  resultName: { flex: 1, fontSize: font.body, color: c.text },
  resultPrice: { fontSize: font.body, color: c.textMuted, fontVariant: ["tabular-nums"] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));

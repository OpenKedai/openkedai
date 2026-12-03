import { formatStock } from "@openkedai/core";
import type { ReactNode } from "react";
import { FlatList, View } from "react-native";
import type { StockFilter, StockView } from "../pos/stock";
import { SearchBar } from "../register/SearchBar";
import { useReadyPos } from "../state/pos-provider";
import { Segmented } from "../ui/components";
import { ANDROID, Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { StockBadge } from "./StockBadge";

/** Tracked items with on hand (ADR 0040): All, Low (low or out) or Below zero, searched. */
export function StockList({
  views,
  filter,
  onFilter,
  query,
  onQuery,
  selectedId,
  onSelect,
  header,
  bottomInset,
}: {
  views: StockView[] | null;
  filter: StockFilter;
  onFilter: (filter: StockFilter) => void;
  query: string;
  onQuery: (query: string) => void;
  selectedId: string | null;
  onSelect: (view: StockView) => void;
  header: ReactNode;
  bottomInset: number;
}) {
  const styles = useStyles();
  const { t } = useReadyPos();
  const nothing = views !== null && views.length === 0;
  return (
    <FlatList
      data={views ?? []}
      keyExtractor={(view) => view.product.id}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.list, { paddingBottom: space.lg + bottomInset }]}
      ListHeaderComponent={
        <View style={styles.header}>
          {header}
          <Segmented<StockFilter>
            options={[
              { value: "all", label: t("stock.filter.all") },
              { value: "low", label: t("stock.filter.low") },
              { value: "negative", label: t("stock.filter.negative") },
            ]}
            value={filter}
            onChange={onFilter}
            testID="stock-filter"
          />
          <View style={styles.search}>
            <SearchBar
              query={query}
              onQuery={onQuery}
              onSubmit={() => undefined}
              placeholder={t("stock.search")}
              testID="stock-search"
            />
          </View>
        </View>
      }
      ListEmptyComponent={
        nothing ? (
          <Text style={styles.empty} testID="stock-empty">
            {query.trim() !== "" || filter !== "all" ? t("stock.noMatch") : t("stock.empty")}
          </Text>
        ) : undefined
      }
      renderItem={({ item }) => (
        <Tap
          dim={false}
          accessibilityRole="button"
          onPress={() => onSelect(item)}
          testID={`stock-row-${item.product.name}`}
          style={({ pressed }) => [
            styles.row,
            item.product.id === selectedId && styles.selected,
            pressed && !ANDROID && styles.pressed,
          ]}
        >
          <View style={styles.main}>
            <Text style={styles.name} numberOfLines={2}>
              {item.product.name}
            </Text>
            {item.product.sku ? <Text style={styles.code}>{item.product.sku}</Text> : null}
          </View>
          <View style={styles.side}>
            <Text style={[styles.onHand, item.onHand < 0 && styles.negative]}>
              {formatStock(item.onHand, item.product.unit)}
            </Text>
            <StockBadge onHand={item.onHand} product={item.product} />
          </View>
        </Tap>
      )}
    />
  );
}

const useStyles = makeStyles((c) => ({
  list: { padding: space.lg, gap: space.sm },
  header: { gap: space.md, marginBottom: space.xs },
  // The search bar brings its own side padding for the register: take it back here.
  search: { marginHorizontal: -space.md, marginTop: -space.sm },
  empty: { fontSize: font.body, color: c.textMuted, paddingVertical: space.md },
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
  selected: { borderColor: c.primary, backgroundColor: c.primarySoft },
  pressed: { backgroundColor: c.primarySoft },
  main: { flex: 1, gap: 2 },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
  code: { fontSize: font.small, color: c.textMuted },
  side: { alignItems: "flex-end", gap: 2 },
  onHand: {
    fontSize: font.large,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  negative: { color: c.danger },
}));

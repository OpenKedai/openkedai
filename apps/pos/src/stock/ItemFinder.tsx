import type { Product } from "@openkedai/db";
import { useState } from "react";
import { View } from "react-native";
import { lookupScan } from "../pos/scan";
import { searchProducts } from "../pos/search";
import { SearchBar } from "../register/SearchBar";
import { useRegisterKeys } from "../register/use-key-scanner";
import { useReadyPos } from "../state/pos-provider";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * Finding an item for a stock line (ADR 0040): typed names, SKUs and barcodes, a code sent with
 * Enter (a keyboard scanner typing into the field), or a keyboard scanner while nothing is
 * focused. Only items that track stock and are sold themselves are offered; a parent's code
 * offers its variants.
 */
export function ItemFinder({
  onItem,
  onProblem,
  scanning = true,
}: {
  onItem: (product: Product) => void;
  /** A code no item has, or an item that doesn't track stock: said in words. */
  onProblem: (message: string | null) => void;
  /** Whether a keyboard scanner adds here (off while another sheet is up). */
  scanning?: boolean;
}) {
  const styles = useStyles();
  const { t, productIndex, register } = useReadyPos();
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const parentOf = productIndex && typed ? lookupScan(productIndex, typed) : null;
  const variants =
    parentOf?.kind === "product" ? (productIndex?.variants.get(parentOf.product.id) ?? []) : [];
  const results = (
    variants.length > 0
      ? variants
      : productIndex && typed
        ? searchProducts(productIndex, typed)
        : []
  ).slice(0, 8);

  const found = (code: string) => {
    if (!productIndex || !code) return;
    const lookup = lookupScan(productIndex, code, register.scaleRules);
    if (lookup.kind !== "product" && lookup.kind !== "scale") {
      onProblem(t("stock.unknownCode", { code }));
      return;
    }
    const { product } = lookup;
    if (productIndex.variants.has(product.id)) {
      setQuery(code);
      return;
    }
    if (!product.trackStock) {
      onProblem(t("stock.untracked", { name: product.name }));
      return;
    }
    onProblem(null);
    onItem(product);
    setQuery("");
  };

  useRegisterKeys({
    active: scanning,
    onScan: found,
    onTyped: (text) => setQuery((current) => current + text),
  });

  return (
    <View style={styles.finder}>
      <View style={styles.search}>
        <SearchBar
          query={query}
          onQuery={setQuery}
          onSubmit={() => found(typed)}
          placeholder={t("stock.lines.find")}
          testID="stock-find"
        />
      </View>
      {typed && results.length === 0 && parentOf?.kind !== "product" ? (
        <Text style={styles.hint}>{t("stock.lines.none")}</Text>
      ) : null}
      {results.map((product) => (
        <Tap
          key={product.id}
          accessibilityRole="button"
          onPress={() => {
            if (!product.trackStock) {
              onProblem(t("stock.untracked", { name: product.name }));
              return;
            }
            onProblem(null);
            onItem(product);
            setQuery("");
          }}
          style={[styles.result, !product.trackStock && styles.untracked]}
          testID={`stock-find-${product.name}`}
        >
          <Text style={styles.resultName} numberOfLines={2}>
            {product.name}
          </Text>
          {product.sku ? <Text style={styles.code}>{product.sku}</Text> : null}
        </Tap>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  finder: { gap: space.sm },
  // The search bar brings its own side padding for the register: take it back here.
  search: { marginHorizontal: -space.md, marginTop: -space.sm },
  hint: { fontSize: font.body, color: c.textMuted },
  result: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  untracked: { opacity: 0.6 },
  resultName: { flex: 1, fontSize: font.body, color: c.text },
  code: { fontSize: font.small, color: c.textMuted },
}));

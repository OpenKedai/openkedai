import { formatQuantity, formatRate, formatStock, type Money, sen } from "@openkedai/core";
import { useWindowDimensions, View } from "react-native";
import { weighedAmount } from "../pos/weight";
import { useReadyPos } from "../state/pos-provider";
import { StockBadge } from "../stock/StockBadge";
import { Button } from "../ui/components";
import { FadeIn } from "../ui/motion";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touchSmall, WIDE_BREAKPOINT } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import type { Checked } from "./use-price-check";

/**
 * The price check's card: the item's shelf price large (per kg for an item sold by weight), its
 * tax, category, SKU and barcodes, and Add to order. Not a sheet: an overlay docked at the foot
 * of the products, so a keyboard scanner keeps working and the next scan replaces it.
 */
export function PriceCheckCard({
  checked,
  quantity,
  onAdd,
  onClose,
}: {
  checked: Checked;
  /** The quantity set or typed for the next item, for "Add 3". */
  quantity: number | null;
  onAdd: () => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { t, money, unitPrice } = useReadyPos();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  const { product, shelf, taxCode, rateBasisPoints, category, stock, label } = checked;
  const price = (amount: Money) => (product.unit ? unitPrice(amount, product.unit) : money(amount));
  const rate = formatRate(rateBasisPoints);
  const added = shelf.price !== product.price;
  const taxLine =
    rateBasisPoints === 0
      ? t("priceCheck.noTax")
      : t("priceCheck.inclTax", { code: taxCode, rate: `${rate}%` });
  const details = [
    category,
    product.sku ? t("priceCheck.sku", { sku: product.sku }) : null,
    product.barcodes.length > 0
      ? t("priceCheck.barcodes", { codes: product.barcodes.join(", ") })
      : null,
  ].filter((entry): entry is string => entry !== null);
  const labelValue = label
    ? label.embedded === "price"
      ? money(label.price)
      : `${formatQuantity(label.quantity, product.unit)} · ${money(weighedAmount(product, label.quantity, []))}`
    : null;
  return (
    <FadeIn rise={12} style={[styles.dock, wide && styles.dockWide]}>
      <View style={styles.card} testID="price-check-card" accessibilityLiveRegion="polite">
        <View style={styles.head}>
          <Text style={styles.name}>{product.name}</Text>
          <Tap
            accessibilityRole="button"
            accessibilityLabel={t("common.close")}
            onPress={onClose}
            style={styles.close}
            testID="price-check-close"
          >
            <Text style={styles.closeText}>×</Text>
          </Tap>
        </View>
        <Text style={styles.price} testID="price-check-price">
          {price(shelf.price)}
        </Text>
        <Text style={styles.tax}>{taxLine}</Text>
        {added ? (
          <Text style={styles.detail}>
            {t("priceCheck.plusTax", {
              price: price(sen(product.price)),
              code: taxCode,
              rate: `${rate}%`,
            })}
          </Text>
        ) : null}
        {labelValue ? (
          <Text style={styles.label}>{t("priceCheck.label", { value: labelValue })}</Text>
        ) : null}
        {details.map((detail) => (
          <Text key={detail} style={styles.detail} numberOfLines={2}>
            {detail}
          </Text>
        ))}
        {stock ? (
          // Items that track stock, on a till that shows it (ADR 0040).
          <View style={styles.stock}>
            <Text style={styles.stockText} testID="price-check-stock">
              {t("priceCheck.stock", { quantity: formatStock(stock.onHand, product.unit) })}
            </Text>
            <StockBadge onHand={stock.onHand} product={product} />
          </View>
        ) : null}
        <Button
          label={
            quantity !== null && quantity > 1 && !product.unit
              ? t("priceCheck.add.quantity", { quantity })
              : t("priceCheck.add")
          }
          onPress={onAdd}
          style={styles.add}
          testID="price-check-add"
        />
      </View>
    </FadeIn>
  );
}

const useStyles = makeStyles((c) => ({
  dock: { position: "absolute", left: space.md, right: space.md, bottom: space.md },
  dockWide: { left: "auto", width: 420 },
  card: {
    gap: space.xs,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    shadowColor: c.text,
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  name: { flex: 1, fontSize: font.title, fontWeight: "700", color: c.text },
  close: {
    width: touchSmall,
    height: touchSmall,
    marginTop: -space.sm,
    marginRight: -space.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: { fontSize: font.title, color: c.textMuted },
  price: {
    fontSize: 40,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  tax: { fontSize: font.body, color: c.text },
  label: { fontSize: font.body, fontWeight: "600", color: c.primary },
  detail: { fontSize: font.small, color: c.textMuted },
  stock: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs },
  stockText: { fontSize: font.body, fontWeight: "600", color: c.text },
  add: { marginTop: space.sm },
}));

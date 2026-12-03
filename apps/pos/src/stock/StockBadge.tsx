import { type StockState, stockState } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** "Low", "Out" or "Below zero" as a small chip (ADR 0040); nothing when the level is fine. */
export function StockBadge({
  onHand,
  product,
  testID,
}: {
  onHand: number;
  product: Pick<Product, "lowStock">;
  testID?: string;
}) {
  const styles = useStyles();
  const { t } = usePos();
  const state: StockState = stockState(onHand, product.lowStock);
  if (state === "ok") return null;
  const negative = onHand < 0;
  return (
    <View style={[styles.badge, state === "out" ? styles.out : styles.low]} testID={testID}>
      <Text style={[styles.text, state === "out" ? styles.outText : styles.lowText]}>
        {t(
          negative
            ? "stock.state.negative"
            : state === "out"
              ? "stock.state.out"
              : "stock.state.low",
        )}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  low: { backgroundColor: c.primarySoft },
  out: { backgroundColor: c.dangerSoft },
  text: { fontSize: font.small, fontWeight: "600" },
  lowText: { color: c.primary },
  outText: { color: c.danger },
}));

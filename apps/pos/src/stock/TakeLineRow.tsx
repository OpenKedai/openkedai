import { formatStock } from "@openkedai/core";
import { View } from "react-native";
import type { StockTakeLine } from "../pos/stock-take";
import { useReadyPos } from "../state/pos-provider";
import { ANDROID, Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touchSmall } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** A counted item in a stock take: counted, expected and the difference; tap to change it. */
export function TakeLineRow({
  line,
  onPress,
  onRemove,
}: {
  line: StockTakeLine;
  onPress: () => void;
  onRemove: () => void;
}) {
  const styles = useStyles();
  const { t } = useReadyPos();
  const { product, counted, expected, difference } = line;
  const unit = product.unit;
  const diff = difference > 0 ? `+${formatStock(difference, unit)}` : formatStock(difference, unit);
  return (
    <View style={styles.row} testID={`stock-take-line-${product.name}`}>
      <Tap
        dim={false}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.main, pressed && !ANDROID && styles.pressed]}
      >
        <Text style={styles.name} numberOfLines={2}>
          {product.name}
        </Text>
        <View style={styles.figures}>
          <Figure label={t("stock.take.counted")} value={formatStock(counted, unit)} strong />
          <Figure label={t("stock.take.expected")} value={formatStock(expected, unit)} />
          <Figure
            label={t("stock.take.difference")}
            value={diff}
            tone={difference < 0 ? "down" : difference > 0 ? "up" : undefined}
            testID={`stock-take-diff-${product.name}`}
          />
        </View>
      </Tap>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={t("stock.take.removeCount", { name: product.name })}
        onPress={onRemove}
        style={styles.remove}
      >
        <Text style={styles.removeText}>×</Text>
      </Tap>
    </View>
  );
}

function Figure({
  label,
  value,
  strong,
  tone,
  testID,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: "up" | "down" | undefined;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.figure}>
      <Text style={styles.label}>{label}</Text>
      <Text
        style={[
          styles.value,
          strong && styles.strong,
          tone === "down" && styles.down,
          tone === "up" && styles.up,
        ]}
        testID={testID}
      >
        {value}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  main: { flex: 1, gap: space.xs, padding: space.md, borderRadius: radius.md },
  pressed: { backgroundColor: c.primarySoft },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
  figures: { flexDirection: "row", gap: space.lg, flexWrap: "wrap" },
  figure: { minWidth: 72 },
  label: { fontSize: font.small, color: c.textMuted },
  value: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  strong: { fontWeight: "700" },
  down: { color: c.danger, fontWeight: "600" },
  up: { color: c.success, fontWeight: "600" },
  remove: {
    width: touchSmall,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
  },
  removeText: { fontSize: font.title, color: c.textMuted },
}));

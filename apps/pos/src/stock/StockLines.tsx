import type { Product } from "@openkedai/db";
import { View } from "react-native";
import { readStockInput } from "../pos/stock-input";
import { useReadyPos } from "../state/pos-provider";
import { Field, Segmented } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touchSmall } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** A line being typed in a receive or adjust sheet: the item, the amount as typed, its way. */
export type StockLine = { product: Product; text: string; way: "add" | "remove" };

/** Adds `product` to the lines, or puts it first again if it's there already. */
export function withLine(lines: readonly StockLine[], product: Product): StockLine[] {
  const old = lines.find((line) => line.product.id === product.id);
  return [old ?? { product, text: "", way: "remove" }, ...lines.filter((l) => l !== old)];
}

/** Each line's thousandths (signed for an adjustment), or null when one can't be read. */
export function readLines(
  lines: readonly StockLine[],
  signed: boolean,
): { productId: string; amount: number }[] | null {
  const read = lines.map((line) => {
    const value = readStockInput(line.text, line.product.unit, "positive");
    return value === null
      ? null
      : {
          productId: line.product.id,
          amount: signed && line.way === "remove" ? -value : value,
        };
  });
  return read.every((line) => line !== null)
    ? (read as { productId: string; amount: number }[])
    : null;
}

/** The lines of a receive or adjust sheet: name, Take off / Add (adjusting), amount, remove. */
export function StockLines({
  lines,
  onChange,
  signed,
  showErrors,
}: {
  lines: readonly StockLine[];
  onChange: (lines: StockLine[]) => void;
  /** Adjusting: each line takes off or adds. */
  signed: boolean;
  showErrors: boolean;
}) {
  const styles = useStyles();
  const { t } = useReadyPos();
  const set = (index: number, change: Partial<StockLine>) =>
    onChange(lines.map((line, at) => (at === index ? { ...line, ...change } : line)));
  if (lines.length === 0) return <Text style={styles.hint}>{t("stock.lines.empty")}</Text>;
  return (
    <View style={styles.lines}>
      {lines.map((line, index) => {
        const { product } = line;
        const bad =
          showErrors && readStockInput(line.text, product.unit, "positive") === null
            ? t("stock.error.quantity")
            : null;
        return (
          <View key={product.id} style={styles.line} testID={`stock-line-${product.name}`}>
            <View style={styles.head}>
              <Text style={styles.name} numberOfLines={2}>
                {product.name}
              </Text>
              <Tap
                accessibilityRole="button"
                accessibilityLabel={t("stock.remove", { name: product.name })}
                onPress={() => onChange(lines.filter((_, at) => at !== index))}
                style={styles.remove}
              >
                <Text style={styles.removeText}>×</Text>
              </Tap>
            </View>
            {signed ? (
              <Segmented<"remove" | "add">
                options={[
                  { value: "remove", label: t("stock.adjust.remove") },
                  { value: "add", label: t("stock.adjust.add") },
                ]}
                value={line.way}
                onChange={(way) => set(index, { way })}
                testID={`stock-way-${product.name}`}
              />
            ) : null}
            <Field
              label={
                product.unit ? t("stock.quantityIn", { unit: product.unit }) : t("stock.quantity")
              }
              accessibilityLabel={t("stock.quantityOf", { name: product.name })}
              value={line.text}
              onChangeText={(text) => set(index, { text })}
              keyboardType="decimal-pad"
              error={bad}
              testID={`stock-quantity-${product.name}`}
            />
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hint: { fontSize: font.body, color: c.textMuted },
  lines: { gap: space.md },
  line: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { flex: 1, fontSize: font.body, fontWeight: "600", color: c.text },
  remove: {
    width: touchSmall,
    height: touchSmall,
    marginRight: -space.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  removeText: { fontSize: font.title, color: c.textMuted },
}));

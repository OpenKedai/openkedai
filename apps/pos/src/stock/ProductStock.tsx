import { formatStock, type StockRow } from "@openkedai/core";
import { historyCursor } from "@openkedai/db";
import { INTL_TAGS } from "@openkedai/i18n";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { type StockView, stockHistory } from "../pos/stock";
import { useReadyPos } from "../state/pos-provider";
import { useStaff } from "../state/use-clock";
import { Button } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { historyChange, historyDetails, historyKind } from "./history-text";
import { StockBadge } from "./StockBadge";

/**
 * One item's stock (ADR 0040): on hand, its low level, Count / Adjust / Receive for it, and its
 * movements newest first with who and why, 50 at a time.
 */
export function ProductStock({
  view,
  onCount,
  onAdjust,
  onReceive,
}: {
  view: StockView;
  onCount: () => void;
  onAdjust: () => void;
  onReceive: () => void;
}) {
  const styles = useStyles();
  const { t, ctx, locale, stock } = useReadyPos();
  const { names } = useStaff();
  const { product, onHand } = view;
  const [rows, setRows] = useState<StockRow[]>([]);
  const [more, setMore] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the projection's version reloads it
  useEffect(() => {
    let current = true;
    void stockHistory(ctx, product.id).then((page) => {
      if (!current) return;
      setRows(page.rows);
      setMore(page.more);
    });
    return () => {
      current = false;
    };
  }, [ctx, product.id, stock.version]);

  const older = async () => {
    const last = rows.at(-1);
    if (!last) return;
    const page = await stockHistory(ctx, product.id, historyCursor(last));
    setRows([...rows, ...page.rows]);
    setMore(page.more);
  };
  const when = (iso: string) =>
    new Date(iso).toLocaleString(INTL_TAGS[locale], { dateStyle: "medium", timeStyle: "short" });

  return (
    <View style={styles.panel} testID="product-stock">
      <Text style={styles.name}>{product.name}</Text>
      <View style={styles.level}>
        <Text style={styles.onHand} testID="product-stock-on-hand">
          {formatStock(onHand, product.unit)}
        </Text>
        <StockBadge onHand={onHand} product={product} />
      </View>
      {product.lowStock !== null ? (
        <Text style={styles.muted}>
          {t("stock.lowAt", { quantity: formatStock(product.lowStock, product.unit) })}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={t("stock.count")}
          variant="secondary"
          size="small"
          onPress={onCount}
          testID="product-stock-count"
        />
        <Button label={t("stock.adjust")} variant="secondary" size="small" onPress={onAdjust} />
        <Button label={t("stock.receive")} variant="secondary" size="small" onPress={onReceive} />
      </View>
      <Text style={styles.heading}>{t("stock.history")}</Text>
      {rows.length === 0 ? <Text style={styles.muted}>{t("stock.history.empty")}</Text> : null}
      {rows.map((row) => (
        <View key={row.id} style={styles.row} testID={`stock-history-${row.kind}`}>
          <View style={styles.rowHead}>
            <Text style={styles.kind}>{historyKind(t, row)}</Text>
            <Text style={[styles.change, row.delta < 0 && styles.down]}>
              {row.kind === "written_off" ? "0" : historyChange(row, product.unit)}
            </Text>
          </View>
          <Text style={styles.muted}>
            {[when(row.occurredAt), names[row.staffId]].filter(Boolean).join(" · ")}
          </Text>
          {historyDetails(t, row, product.unit).map((detail) => (
            <Text key={detail} style={styles.detail}>
              {detail}
            </Text>
          ))}
        </View>
      ))}
      {more ? (
        <Button label={t("stock.history.more")} variant="ghost" onPress={() => void older()} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.sm },
  name: { fontSize: font.title, fontWeight: "700", color: c.text },
  level: { flexDirection: "row", alignItems: "center", gap: space.md },
  onHand: {
    fontSize: font.hero,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  muted: { fontSize: font.small, color: c.textMuted },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginVertical: space.sm },
  heading: { fontSize: font.large, fontWeight: "700", color: c.text, marginTop: space.sm },
  row: {
    gap: 2,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  rowHead: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  kind: { flex: 1, fontSize: font.body, fontWeight: "600", color: c.text },
  change: {
    fontSize: font.body,
    fontWeight: "600",
    color: c.success,
    fontVariant: ["tabular-nums"],
  },
  down: { color: c.danger },
  detail: { fontSize: font.small, color: c.text },
}));

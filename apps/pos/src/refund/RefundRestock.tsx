import { View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import { Segmented } from "../ui/components";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * Where a refunded line's goods go (ADR 0040): back on the shelf (the default) or written off.
 * Asked only for an item that tracks stock, on a till that shows stock.
 */
export function RefundRestock({
  name,
  restock,
  onChange,
}: {
  name: string;
  restock: boolean;
  onChange: (restock: boolean) => void;
}) {
  const styles = useStyles();
  const { t } = useReadyPos();
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{t("refund.stock")}</Text>
      <View style={styles.choice}>
        <Segmented<"back" | "off">
          options={[
            { value: "back", label: t("refund.backOnShelf") },
            { value: "off", label: t("refund.writeOff") },
          ]}
          value={restock ? "back" : "off"}
          onChange={(value) => onChange(value === "back")}
          testID={`refund-restock-${name}`}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, flexWrap: "wrap" },
  label: { fontSize: font.small, color: c.textMuted },
  choice: { flex: 1, minWidth: 220 },
}));

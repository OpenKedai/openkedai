import { formatStock } from "@openkedai/core";
import { View } from "react-native";
import { usePos } from "../state/pos-provider";
import { FadeIn } from "../ui/motion";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, space, touchSmall } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import type { StockNotice as Notice } from "./use-stock-warning";

/** The out-of-stock notice under the search (ADR 0040): amber, a warning; the item was added. */
export function StockNotice({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const styles = useStyles();
  const { t } = usePos();
  const { product, onHand } = notice;
  return (
    <FadeIn rise={-6}>
      <View style={styles.notice} testID="stock-notice" accessibilityLiveRegion="polite">
        <Text style={styles.text}>
          {t("stock.warning", { name: product.name, onHand: formatStock(onHand, product.unit) })}
        </Text>
        <Tap
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          onPress={onClose}
          style={styles.close}
          testID="stock-notice-close"
        >
          <Text style={styles.closeText}>×</Text>
        </Tap>
      </View>
    </FadeIn>
  );
}

const useStyles = makeStyles((c) => ({
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginHorizontal: space.md,
    marginTop: space.sm,
    paddingLeft: space.md,
    borderRadius: 10,
    backgroundColor: c.primarySoft,
  },
  text: { flex: 1, fontSize: font.body, color: c.text, paddingVertical: space.sm },
  close: {
    width: touchSmall,
    minHeight: touchSmall,
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: { fontSize: font.title, color: c.textMuted },
}));

import { View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Button } from "../ui/components";
import { FadeIn } from "../ui/motion";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touchSmall } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import type { useRetailRegister } from "./use-retail-register";

type Search = ReturnType<typeof useRetailRegister>;

/**
 * The search's tools: Qty (the pad), Check price and Custom amount. Beside the field on a tablet,
 * in a row under it on a phone.
 */
export function SearchTools({
  search,
  small,
  onQty,
}: {
  search: Search;
  small: boolean;
  onQty: () => void;
}) {
  const styles = useStyles();
  const { t } = usePos();
  const size = small ? "small" : "normal";
  const checking = search.check.on;
  return (
    <View style={[styles.tools, small && styles.toolsRow]}>
      <Button
        label={t("register.qty")}
        variant="secondary"
        size={size}
        onPress={onQty}
        style={small ? styles.grow : undefined}
        testID="register-qty"
      />
      <Button
        label={t("priceCheck.button")}
        variant={checking ? "primary" : "secondary"}
        size={size}
        onPress={() => (checking ? search.check.stop() : search.check.start())}
        style={small ? styles.grow : undefined}
        testID="price-check"
      />
      <Button
        label={t("register.customAmount")}
        variant="secondary"
        size={size}
        onPress={() => search.askPrice({ kind: "custom" })}
        style={small ? styles.grow : undefined}
        testID="custom-amount"
      />
    </View>
  );
}

/**
 * Under the search: the quantity the next scan or tap takes (with ×), and the price check's strip
 * while it is on (with Done).
 */
export function SearchState({ search }: { search: Search }) {
  const styles = useStyles();
  const { t } = usePos();
  const { entry, check } = search;
  const quantity = entry.kind === "quantity" ? entry.quantity : null;
  if (quantity === null && !check.on) return null;
  return (
    <View style={styles.state}>
      {check.on ? (
        <FadeIn rise={-6}>
          <View style={styles.strip} testID="price-check-strip">
            <Text style={styles.stripText}>{t("priceCheck.on")}</Text>
            <Button
              label={t("priceCheck.done")}
              variant="secondary"
              size="small"
              onPress={check.stop}
              testID="price-check-done"
            />
          </View>
        </FadeIn>
      ) : null}
      {quantity !== null ? (
        <View style={styles.chip} testID="qty-chip">
          <Text style={styles.chipText}>{t("register.qtyNext", { quantity })}</Text>
          <Tap
            accessibilityRole="button"
            accessibilityLabel={t("register.qtyClear")}
            onPress={() => {
              search.setPad(null);
              if (search.query !== entry.search) search.setQuery(entry.search);
            }}
            style={styles.chipClear}
            testID="qty-clear"
          >
            <Text style={styles.chipClearText}>×</Text>
          </Tap>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  tools: { flexDirection: "row", gap: space.sm },
  toolsRow: { paddingHorizontal: space.md, paddingTop: space.sm },
  grow: { flexGrow: 1, flexBasis: 0 },
  state: { gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingLeft: space.md,
    paddingVertical: space.xs,
    paddingRight: space.xs,
    borderRadius: radius.md,
    backgroundColor: c.primarySoft,
  },
  stripText: { flex: 1, fontSize: font.body, color: c.text },
  chip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    minHeight: touchSmall,
    paddingLeft: space.md,
    borderRadius: touchSmall / 2,
    borderWidth: 1,
    borderColor: c.primary,
    backgroundColor: c.primarySoft,
  },
  chipText: { fontSize: font.body, fontWeight: "600", color: c.text },
  chipClear: {
    width: touchSmall,
    minHeight: touchSmall,
    alignItems: "center",
    justifyContent: "center",
  },
  chipClearText: { fontSize: font.title, color: c.textMuted },
}));

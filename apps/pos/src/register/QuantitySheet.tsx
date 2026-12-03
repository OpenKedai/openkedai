import { useEffect, useState } from "react";
import { View } from "react-native";
import { readPadQuantity } from "../pos/quantity-entry";
import { useReadyPos } from "../state/pos-provider";
import { Button, Sheet, useShared } from "../ui/components";
import { haptic } from "../ui/haptics";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "⌫"] as const;

/**
 * The Qty pad (the till plan's Part B): a whole number from 1 to 999 for the next scan or tap,
 * for staff without a keyboard. Set closes it; the register shows the quantity until it is used.
 */
export function QuantitySheet({
  visible,
  onClose,
  onSet,
}: {
  visible: boolean;
  onClose: () => void;
  onSet: (quantity: number) => void;
}) {
  const styles = useStyles();
  const shared = useShared();
  const { t } = useReadyPos();
  const [text, setText] = useState("");
  useEffect(() => {
    if (visible) setText("");
  }, [visible]);
  if (!visible) return null;
  const read = readPadQuantity(text);
  const problem =
    text === "" || read.ok
      ? null
      : t(read.reason === "tooMany" ? "register.qtyTooMany" : "register.qtyWhole");

  const press = (key: (typeof KEYS)[number]) => {
    haptic.tick();
    if (key === "⌫") setText((current) => current.slice(0, -1));
    // Four digits at most: enough to say "up to 999" rather than type on.
    else setText((current) => (current.length >= 4 ? current : `${current}${key}`));
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{t("register.qtyTitle")}</Text>
      <View style={styles.display} accessibilityLiveRegion="polite">
        <Text style={styles.amount} testID="qty-value">
          {text === "" ? " " : `× ${text}`}
        </Text>
      </View>
      {problem ? <Text style={shared.error}>{problem}</Text> : null}
      <View style={styles.pad}>
        {KEYS.map((key) => (
          <Tap
            key={key}
            accessibilityRole="button"
            accessibilityLabel={key === "⌫" ? t("register.qtyDelete") : key}
            onPress={() => press(key)}
            style={styles.key}
            testID={`qty-key-${key === "⌫" ? "delete" : key}`}
          >
            <Text style={styles.keyText}>{key}</Text>
          </Tap>
        ))}
      </View>
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={t("register.qtySet")}
          disabled={!read.ok}
          onPress={() => read.ok && onSet(read.quantity)}
          style={styles.action}
          testID="qty-set"
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  display: {
    minHeight: touch + space.md,
    borderRadius: radius.md,
    backgroundColor: c.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  amount: { fontSize: font.hero, fontWeight: "700", fontVariant: ["tabular-nums"], color: c.text },
  pad: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "center" },
  key: {
    width: "31%",
    minHeight: touch + space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  keyText: {
    fontSize: font.title,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    color: c.text,
  },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
}));

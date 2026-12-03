import { type Money, parseMoney } from "@openkedai/core";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Sheet, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";

/** Cash in or out of the drawer that isn't a sale: an amount and a reason. */
export function CashMovementSheet({
  direction,
  onClose,
  onRecord,
}: {
  direction: "in" | "out" | null;
  onClose: () => void;
  onRecord: (movement: { direction: "in" | "out"; amount: Money; reason: string }) => void;
}) {
  const shared = useShared();
  const { t, ctx } = useReadyPos();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  // Kept while the sheet slides away, so its title doesn't change on the way out.
  const [shown, setShown] = useState<"in" | "out">("in");
  useEffect(() => {
    if (direction) {
      setShown(direction);
      setAmount("");
      setReason("");
    }
  }, [direction]);
  const parsed = parseMoney(amount, ctx.pack.currency.minorUnits);
  const valid = parsed !== null && parsed > 0 && reason.trim() !== "";

  return (
    <Sheet visible={direction !== null} onClose={onClose}>
      <Text style={shared.title}>{shown === "out" ? t("shift.cashOut") : t("shift.cashIn")}</Text>
      <Field
        label={t("shift.amount")}
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        testID="movement-amount"
      />
      <Field
        label={t("shift.reason")}
        value={reason}
        onChangeText={setReason}
        placeholder={t("shift.reasonHint")}
        testID="movement-reason"
      />
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={t("shift.record")}
          disabled={!valid}
          onPress={() =>
            direction && parsed !== null && onRecord({ direction, amount: parsed, reason })
          }
          testID="movement-record"
          style={styles.action}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  // The same two equal buttons as every other sheet (these had a plain Cancel at the side).
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});

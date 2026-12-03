import { type Discount, parseMoney, parseRate } from "@openkedai/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Segmented, Sheet } from "../ui/components";
import { space } from "../ui/theme";

type Props = {
  visible: boolean;
  current: Discount | undefined;
  onClose: () => void;
  onApply: (discount: Discount | null) => void;
};

/** A discount on the whole bill: a percentage or a fixed amount. */
export function DiscountSheet({ visible, current, onClose, onApply }: Props) {
  const { t, ctx } = useReadyPos();
  const { symbol, minorUnits } = ctx.pack.currency;
  const [kind, setKind] = useState<Discount["type"]>("percent");
  const [text, setText] = useState("");

  const discount: Discount | null =
    kind === "percent"
      ? (() => {
          const basisPoints = parseRate(text);
          return basisPoints === null ? null : { type: "percent", basisPoints };
        })()
      : (() => {
          const amount = parseMoney(text, minorUnits);
          return amount === null || amount < 0 ? null : { type: "amount", amount };
        })();

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Segmented
        options={[
          { value: "percent", label: "%" },
          { value: "amount", label: symbol },
        ]}
        value={kind}
        onChange={setKind}
      />
      <Field
        label={t("cart.billDiscount")}
        value={text}
        onChangeText={setText}
        keyboardType="decimal-pad"
        autoFocus
      />
      <View style={styles.actions}>
        {current ? (
          <Button
            label={t("cart.removeDiscount")}
            variant="secondary"
            onPress={() => onApply(null)}
            style={styles.action}
          />
        ) : (
          <Button
            label={t("common.cancel")}
            variant="secondary"
            onPress={onClose}
            style={styles.action}
          />
        )}
        <Button
          label={t("common.confirm")}
          disabled={!discount}
          onPress={() => onApply(discount)}
          style={styles.action}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});

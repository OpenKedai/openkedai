import { updateOutlet } from "@openkedai/db";
import { StyleSheet, View } from "react-native";
import { currentOutlet } from "../pos/context";
import { setShiftsRequired, shiftsRequired } from "../pos/shifts";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { ToggleRow, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";

/** Whether this device needs a shift to take payments, and the outlet's blind-close rule. */
export function ShiftsPanel() {
  const shared = useShared();
  const { t, ctx } = useReadyPos();
  const { value, reload } = useAsync(
    async () => ({
      required: await shiftsRequired(ctx),
      blind: (await currentOutlet(ctx)).shiftBlindClose,
    }),
    [ctx],
  );
  if (!value) return null;

  return (
    <View style={styles.panel}>
      <ToggleRow
        label={t("settings.shiftsRequired")}
        value={value.required}
        onChange={async (on) => {
          await setShiftsRequired(ctx, on);
          await reload();
        }}
        testID="shifts-required"
      />
      <Text style={shared.subtitle}>{t("settings.shiftsRequiredHint")}</Text>
      <ToggleRow
        label={t("settings.blindClose")}
        value={value.blind}
        onChange={async (on) => {
          await updateOutlet(ctx.db, ctx.outletId, { shiftBlindClose: on });
          await reload();
        }}
        testID="blind-close"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.sm },
});

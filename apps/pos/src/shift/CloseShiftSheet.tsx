import { type Money, parseMoney, type ShiftReport, subtract } from "@openkedai/core";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Row, Sheet, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** Count the drawer and close the shift. Blind close hides the expected cash. */
export function CloseShiftSheet({
  report,
  blind,
  onClose,
  onConfirm,
}: {
  /** The shift's X-report, or null when the sheet is hidden. */
  report: ShiftReport | null;
  blind: boolean;
  onClose: () => void;
  onConfirm: (counted: Money) => void;
}) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, ctx } = useReadyPos();
  const [counted, setCounted] = useState("");
  useEffect(() => {
    if (report) setCounted("");
  }, [report]);
  const parsed = parseMoney(counted, ctx.pack.currency.minorUnits);
  const valid = parsed !== null && parsed >= 0;

  return (
    <Sheet visible={report !== null} onClose={onClose}>
      <Text style={shared.title}>{t("shift.count")}</Text>
      {report && report.openOrders > 0 ? (
        <Text style={styles.warning}>{t("shift.openOrders", { count: report.openOrders })}</Text>
      ) : null}
      <Field
        label={t("shift.counted")}
        value={counted}
        onChangeText={setCounted}
        keyboardType="decimal-pad"
        testID="counted-cash"
      />
      {report && !blind ? (
        <View>
          <Row label={t("report.expected")} value={money(report.cash.expected)} />
          {valid ? (
            <Row
              label={t("report.variance")}
              value={money(subtract(parsed, report.cash.expected))}
              strong
            />
          ) : null}
        </View>
      ) : null}
      {report && blind ? <Text style={shared.subtitle}>{t("shift.blind")}</Text> : null}
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={t("shift.close")}
          variant="danger"
          disabled={!valid}
          onPress={() => parsed !== null && onConfirm(parsed)}
          testID="confirm-close-shift"
          style={styles.action}
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  // The same two equal buttons as every other sheet (these had a plain Cancel at the side).
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
  warning: {
    color: c.danger,
    backgroundColor: c.dangerSoft,
    padding: space.sm,
    borderRadius: radius.sm,
  },
}));

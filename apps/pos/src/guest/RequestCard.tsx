import { sen } from "@openkedai/core";
import type { StaffGuestRequest } from "@openkedai/sync";
import { useState } from "react";
import { View } from "react-native";
import { minutesSince } from "../pos/tables";
import { useReadyPos } from "../state/pos-provider";
import { Button } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * One guest's request (ADR 0028): the table, how long it has waited, what they asked for, and
 * Accept or Reject. Rejecting asks once more on the card itself.
 */
export function RequestCard({
  request,
  onAccept,
  onReject,
}: {
  request: StaffGuestRequest;
  onAccept?: () => Promise<void>;
  onReject?: () => Promise<void>;
}) {
  const styles = useStyles();
  const { t, money, ctx } = useReadyPos();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const run = (action: (() => Promise<void>) | undefined) => async () => {
    if (!action) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };
  const waiting = request.status === "waiting";

  return (
    <View style={styles.card} testID="qr-request">
      <View style={styles.head}>
        <Text style={styles.table}>{t("qr.table", { name: request.tableName })}</Text>
        <Text style={styles.muted}>
          {waiting
            ? t("qr.minutes", { minutes: minutesSince(ctx, request.createdAt) })
            : t("qr.auto")}
        </Text>
      </View>
      {request.lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a request's lines never change.
        <View key={`${line.productId}-${index}`} style={styles.line}>
          <View style={styles.lineText}>
            <Text style={styles.item}>
              {line.quantity} × {line.name}
            </Text>
            {line.modifiers.length > 0 ? (
              <Text style={styles.muted}>{line.modifiers.map((m) => m.name).join(", ")}</Text>
            ) : null}
            {line.note ? <Text style={styles.note}>{line.note}</Text> : null}
          </View>
          <Text style={styles.amount}>{money(sen(line.amount))}</Text>
        </View>
      ))}
      <View style={styles.head}>
        <Text style={styles.item}>{t("guest.itemsTotal")}</Text>
        <Text style={styles.item}>{money(sen(request.total))}</Text>
      </View>
      {waiting && confirming ? (
        <>
          <Text style={styles.muted}>{t("qr.confirmReject", { table: request.tableName })}</Text>
          <View style={styles.actions}>
            <Button
              label={t("common.cancel")}
              variant="secondary"
              onPress={() => setConfirming(false)}
              style={styles.action}
            />
            <Button
              label={t("qr.reject")}
              variant="danger"
              disabled={busy}
              onPress={run(onReject)}
              style={styles.action}
              testID="qr-reject-confirm"
            />
          </View>
        </>
      ) : waiting ? (
        <View style={styles.actions}>
          <Button
            label={t("qr.reject")}
            variant="secondary"
            disabled={busy}
            onPress={() => setConfirming(true)}
            style={styles.action}
            testID="qr-reject"
          />
          <Button
            label={t("qr.accept")}
            disabled={busy}
            onPress={run(onAccept)}
            style={styles.action}
            testID="qr-accept"
          />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    padding: space.lg,
    gap: space.sm,
    flexGrow: 1,
    flexBasis: 320,
    maxWidth: 560,
  },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  table: { fontSize: font.large, fontWeight: "700", color: c.text },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  lineText: { flexShrink: 1 },
  item: { fontSize: font.body, fontWeight: "600", color: c.text },
  amount: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  muted: { fontSize: font.small, color: c.textMuted },
  note: { fontSize: font.small, color: c.primary, fontStyle: "italic" },
  actions: { flexDirection: "row", gap: space.sm, marginTop: space.xs },
  action: { flex: 1 },
}));

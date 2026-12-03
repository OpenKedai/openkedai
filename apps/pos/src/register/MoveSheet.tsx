import { billableLines, formatQuantity, type Order } from "@openkedai/core";
import { useState } from "react";
import { View } from "react-native";
import { listOpenOrders } from "../pos/orders";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Chip, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Toggle } from "../ui/Toggle";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { Stepper } from "./Stepper";

export type MoveTarget = { kind: "order"; orderId: string } | { kind: "new" };

type Props = {
  order: Order | null;
  onClose: () => void;
  onMove: (lines: { lineId: string; quantity: number }[], target: MoveTarget) => Promise<void>;
};

/**
 * Move some items to another open order, or to a new one. A line sold by weight moves whole
 * (ADR 0039): a switch, not a stepper.
 */
export function MoveSheet({ order, onClose, onMove }: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, dataVersion } = useReadyPos();
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [target, setTarget] = useState<MoveTarget>({ kind: "new" });
  const [busy, setBusy] = useState(false);
  const { value: others } = useAsync(
    async () => (order ? (await listOpenOrders(ctx)).filter((other) => other.id !== order.id) : []),
    [ctx, order?.id, dataVersion],
  );

  if (!order) return null;
  const lines = billableLines(order);
  const chosen = [...counts].filter(([, quantity]) => quantity > 0);
  const label = (other: Order) =>
    other.tableNumber
      ? t("register.table", { number: other.tableNumber })
      : `${t(`channel.${other.channel}`)} ${other.opened.at.slice(11, 16)}`;

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{t("move.title")}</Text>
      <SheetScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {lines.map((line) => (
          <View key={line.lineId} style={styles.line}>
            <Text style={styles.name} numberOfLines={2}>
              {line.unit
                ? `${formatQuantity(line.quantity, line.unit)} ${line.name}`
                : `${line.quantity} × ${line.name}`}
            </Text>
            {line.unit ? (
              <Toggle
                value={(counts.get(line.lineId) ?? 0) > 0}
                onChange={(on) =>
                  setCounts(new Map(counts).set(line.lineId, on ? line.quantity : 0))
                }
              />
            ) : (
              <Stepper
                value={counts.get(line.lineId) ?? 0}
                min={0}
                max={line.quantity}
                onChange={(quantity) => setCounts(new Map(counts).set(line.lineId, quantity))}
              />
            )}
          </View>
        ))}
      </SheetScrollView>
      <Text style={shared.label}>{t("move.to")}</Text>
      <View style={styles.targets}>
        <Chip
          label={t("move.newOrder")}
          selected={target.kind === "new"}
          onPress={() => setTarget({ kind: "new" })}
        />
        {(others ?? []).map((other) => (
          <Chip
            key={other.id}
            label={label(other)}
            selected={target.kind === "order" && target.orderId === other.id}
            onPress={() => setTarget({ kind: "order", orderId: other.id })}
          />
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
          label={t("move.confirm")}
          disabled={chosen.length === 0 || busy}
          onPress={async () => {
            setBusy(true);
            try {
              await onMove(
                chosen.map(([lineId, quantity]) => ({ lineId, quantity })),
                target,
              );
            } finally {
              setBusy(false);
            }
          }}
          style={styles.action}
          testID="move-confirm"
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  list: { maxHeight: 320 },
  listContent: { gap: space.sm },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    paddingVertical: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: c.surfaceMuted,
  },
  name: { flex: 1, fontSize: font.body, color: c.text },
  targets: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
}));

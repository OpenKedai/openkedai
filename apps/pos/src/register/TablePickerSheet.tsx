import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { floorState, type TableState } from "../pos/tables";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Chip, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";

type Props = {
  visible: boolean;
  /** The order being moved, left out of the busy tables. */
  orderId: string;
  onClose: () => void;
  /** A free table: the order moves there. A busy one: the order joins that table's order. */
  onPick: (state: TableState) => Promise<void>;
};

/** Choose the table to move an order to. */
export function TablePickerSheet({ visible, orderId, onClose, onPick }: Props) {
  const shared = useShared();
  const { t, ctx, dataVersion } = useReadyPos();
  const { value } = useAsync(
    async () => (visible ? (await floorState(ctx)).tables : []),
    [ctx, visible, dataVersion],
  );
  const [picked, setPicked] = useState<TableState | null>(null);
  const [busy, setBusy] = useState(false);
  if (!visible) return null;
  const tables = (value ?? []).filter(
    (state) => !state.orders.some((order) => order.id === orderId),
  );
  const joins = picked !== null && picked.orders.length > 0;

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{t("tables.moveTitle")}</Text>
      <SheetScrollView contentContainerStyle={styles.tables}>
        {tables.map((state) => (
          <Chip
            key={state.table.id}
            label={`${state.table.name} · ${t(`tables.status.${state.status}`)}`}
            selected={picked?.table.id === state.table.id}
            onPress={() => setPicked(state)}
          />
        ))}
      </SheetScrollView>
      {joins ? <Text style={shared.subtitle}>{t("tables.mergeHint")}</Text> : null}
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={joins ? t("tables.merge") : t("tables.move")}
          disabled={!picked || busy}
          onPress={async () => {
            if (!picked) return;
            setBusy(true);
            try {
              await onPick(picked);
              setPicked(null);
            } finally {
              setBusy(false);
            }
          }}
          style={styles.action}
          testID="move-table"
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tables: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});

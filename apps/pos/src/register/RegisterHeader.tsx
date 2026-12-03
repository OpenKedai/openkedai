import type { Order, SalesChannel } from "@openkedai/core";
import { useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import type { ClockState } from "../state/use-clock";
import { Button, Chip, Segmented } from "../ui/components";
import { Text, TextInput } from "../ui/text";
import { font, radius, space, touch, touchSmall } from "../ui/theme";
import { makeStyles, useColors } from "../ui/use-theme";
import { StaffMenuSheet } from "./StaffMenuSheet";

type Props = {
  order: Order | null;
  wide: boolean;
  channel: SalesChannel;
  onChannel: (channel: SalesChannel) => void;
  table: string;
  onTable: (table: string) => void;
  openCount: number;
  /** For the staff menu: open a shift, and the signed-in staff member's clock (ADR 0034). */
  needsShift: boolean;
  clock: ClockState;
  onNewOrder: () => void;
  /**
   * The retail register (ADR 0038): no channel, table, floor plan or QR orders; `leading` takes
   * the order side's place (the camera's Scan button).
   */
  retail?: boolean;
  leading?: ReactNode;
};

/**
 * The register's top bar: the order's channel and table, the screens used while serving (open
 * orders, tables, QR orders), and the staff member's menu for the rest. Warnings go in the
 * status strip under it.
 */
export function RegisterHeader({
  order,
  wide,
  channel,
  onChannel,
  table,
  onTable,
  openCount,
  needsShift,
  clock,
  onNewOrder,
  retail = false,
  leading,
}: Props) {
  const styles = useStyles();
  const c = useColors();
  const { t, staff, floor, pendingTable, setPendingTable, guest } = useReadyPos();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const size = wide ? "normal" : "small";
  const hasTables = !retail && (floor?.tables.length ?? 0) > 0;
  const qrOrders = !retail && guest?.available;

  const tableField =
    !retail && !order && !pendingTable && channel === "dine_in" ? (
      <TextInput
        value={table}
        onChangeText={onTable}
        placeholder={t("register.noTable")}
        placeholderTextColor={c.textMuted}
        style={[styles.table, !wide && styles.tableNarrow]}
        testID="table-number"
      />
    ) : null;

  return (
    <View style={[styles.header, !wide && styles.headerNarrow]} testID="register-header">
      {/* A retail phone's bar is one row: Scan joins the buttons. */}
      {retail && !wide ? null : (
        <View style={styles.headerOrder}>
          {retail ? (
            leading
          ) : order ? (
            <Text style={styles.orderLabel}>
              {t(`channel.${order.channel}`)}
              {order.tableNumber ? ` · ${t("register.table", { number: order.tableNumber })}` : ""}
            </Text>
          ) : pendingTable ? (
            <>
              <Text style={styles.orderLabel}>
                {t("channel.dine_in")} · {t("register.table", { number: pendingTable.name })}
              </Text>
              <Chip label={t("tables.clear")} onPress={() => setPendingTable(null)} />
            </>
          ) : (
            <>
              <View style={styles.channel}>
                <Segmented
                  options={(["dine_in", "takeaway", "delivery"] as const).map((value) => ({
                    value,
                    label: t(`channel.${value}`),
                  }))}
                  value={channel}
                  onChange={onChannel}
                  fit="labels"
                />
              </View>
              {wide ? tableField : null}
            </>
          )}
        </View>
      )}
      <View style={[styles.headerActions, !wide && styles.headerActionsNarrow]}>
        {/* On a phone the table number shares the buttons' row, so the bar takes two rows. */}
        {wide ? null : retail ? <View style={styles.leadingNarrow}>{leading}</View> : tableField}
        {order || pendingTable ? (
          <Button
            label={t("register.newOrder")}
            variant="secondary"
            size={size}
            onPress={onNewOrder}
          />
        ) : null}
        {qrOrders && guest ? (
          <Button
            label={t("qr.button", { count: guest.waiting.length })}
            variant="secondary"
            size={size}
            onPress={() => router.push("/guest")}
            testID="qr-orders-button"
          />
        ) : null}
        {hasTables ? (
          <Button
            label={t("tables.title")}
            variant="secondary"
            size={size}
            onPress={() => router.push("/tables")}
            testID="tables"
          />
        ) : null}
        <Button
          label={t("register.held", { count: openCount })}
          variant="secondary"
          size={size}
          onPress={() => router.push("/orders")}
          testID="open-orders"
        />
        <Button
          label={staff.name}
          variant="secondary"
          size={size}
          onPress={() => setMenuOpen(true)}
          style={styles.staff}
          testID="staff-menu"
        />
      </View>
      <StaffMenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        clock={clock}
        needsShift={needsShift}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  headerNarrow: { flexDirection: "column", alignItems: "stretch" },
  // The order's side keeps its size; the buttons wrap onto more rows in what's left (in iPad
  // portrait they used to run over the table number instead).
  headerOrder: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
    flexShrink: 0,
  },
  // Channels as wide as their labels, at full size (Malay's "Makan di sini" was squeezed).
  channel: { flexShrink: 1 },
  // Wide enough for the placeholder in each language ("Tiada meja").
  table: {
    width: 112,
    minHeight: touch,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: font.body,
    color: c.text,
  },
  orderLabel: { fontSize: font.large, fontWeight: "700", color: c.text },
  headerActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    flexShrink: 1,
    gap: space.xs,
    justifyContent: "flex-end",
  },
  headerActionsNarrow: { flexWrap: "wrap", justifyContent: "flex-end" },
  // Small buttons are 44 high on a phone; the table number matches them, at the row's start,
  // and is a little narrower so Tables, Open orders and the name still fit beside it.
  tableNarrow: {
    width: 100,
    minHeight: touchSmall,
    paddingHorizontal: space.sm,
    marginRight: "auto",
  },
  leadingNarrow: { marginRight: "auto" },
  // A long name wraps rather than pushing the other buttons onto another row.
  staff: { maxWidth: 160 },
}));

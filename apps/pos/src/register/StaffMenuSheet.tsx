import { type Href, useRouter } from "expo-router";
import { View } from "react-native";
import { clockTime } from "../pos/attendance";
import { mayManageStockAs } from "../pos/stock";
import { useReadyPos } from "../state/pos-provider";
import type { ClockState } from "../state/use-clock";
import { Button, Sheet, useShared } from "../ui/components";
import { ANDROID, Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

type Props = {
  visible: boolean;
  onClose: () => void;
  clock: ClockState;
  needsShift: boolean;
};

/**
 * The signed-in staff member's menu from the register's top bar: hours, shift, stock, labels,
 * settings, lock.
 */
export function StaffMenuSheet({ visible, onClose, clock, needsShift }: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t, staff, logout, stock, register } = useReadyPos();
  // Stock (ADR 0040) for the staff the outlet's stockRole allows, on a till that shows stock.
  const stockAllowed = stock.shown && mayManageStockAs({ stockRole: register.stockRole }, staff);
  const router = useRouter();
  const go = (href: Href) => {
    onClose();
    router.push(href);
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text style={shared.title}>{staff.name}</Text>
      <View style={styles.list}>
        <Item
          label={t("attendance.title")}
          detail={
            clock.session?.in
              ? t("register.clockedIn", { time: clockTime(clock.session.in.at) })
              : t("register.clockIn")
          }
          detailTestID="clock-status"
          onPress={() => go("/attendance")}
          testID="clock"
        />
        <Item
          label={needsShift ? t("register.openShift") : t("register.shift")}
          onPress={() => go("/shift")}
          testID="shift"
        />
        {stockAllowed ? (
          <Item label={t("stock.title")} onPress={() => go("/stock")} testID="stock" />
        ) : null}
        <Item label={t("labels.title")} onPress={() => go("/labels")} testID="labels" />
        {staff.role !== "cashier" ? (
          <Item label={t("register.settings")} onPress={() => go("/settings")} testID="settings" />
        ) : null}
        <Item
          label={t("register.logout")}
          onPress={() => {
            onClose();
            logout();
          }}
          testID="lock"
        />
      </View>
      <Button label={t("common.close")} variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

function Item({
  label,
  detail,
  detailTestID,
  onPress,
  testID,
}: {
  label: string;
  detail?: string;
  detailTestID?: string;
  onPress: () => void;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <Tap
      dim={false}
      accessibilityRole="button"
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.item, pressed && !ANDROID && styles.pressed]}
    >
      <Text style={styles.label}>{label}</Text>
      {detail ? (
        <Text style={styles.detail} testID={detailTestID}>
          {detail}
        </Text>
      ) : null}
    </Tap>
  );
}

const useStyles = makeStyles((c) => ({
  list: { gap: space.sm },
  item: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  pressed: { backgroundColor: c.primarySoft },
  label: { fontSize: font.body, fontWeight: "600", color: c.text },
  detail: { fontSize: font.body, color: c.textMuted, flexShrink: 1, textAlign: "right" },
}));

import { View } from "react-native";
import { minutesSince, type TableState } from "../pos/tables";
import { useReadyPos } from "../state/pos-provider";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** Each status keeps its colour in both themes: a tint with its line in the signal's colour. */
const useTone = makeStyles((c) => ({
  free: { backgroundColor: c.surface, borderColor: c.border },
  ordering: { backgroundColor: c.primarySoft, borderColor: c.primary },
  billPrinted: { backgroundColor: c.dangerSoft, borderColor: c.danger },
  paid: { backgroundColor: c.successSoft, borderColor: c.success },
}));

/** One table on the floor plan: its name, status, time since seated and what's on it. */
export function TableTile({
  state,
  wide,
  onPress,
}: {
  state: TableState;
  wide: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const tone = useTone();
  const { t, money, ctx } = useReadyPos();
  const minutes = state.since ? minutesSince(ctx, state.since) : null;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${t("register.table", { number: state.table.name })}, ${t(`tables.status.${state.status}`)}`}
      onPress={onPress}
      style={[styles.tile, wide ? styles.tileWide : styles.tileNarrow, tone[state.status]]}
      testID={`table-${state.table.name}`}
    >
      <Text style={styles.name} numberOfLines={1}>
        {state.table.name}
      </Text>
      <Text style={styles.status}>{t(`tables.status.${state.status}`)}</Text>
      <View style={styles.footer}>
        {minutes !== null ? (
          <Text style={styles.detail}>
            {state.status === "paid"
              ? t("tables.paidAgo", { minutes })
              : t("tables.seatedFor", { minutes })}
          </Text>
        ) : (
          <Text style={styles.detail}>{t("tables.seats", { count: state.table.seats })}</Text>
        )}
        {state.status === "ordering" || state.status === "billPrinted" ? (
          <Text style={styles.amount}>{money(state.total)}</Text>
        ) : null}
      </View>
    </Tap>
  );
}

const useStyles = makeStyles((c) => ({
  tile: {
    minHeight: 104,
    borderRadius: radius.md,
    borderWidth: 2,
    padding: space.md,
    gap: space.xs,
    justifyContent: "space-between",
  },
  tileWide: { width: 156 },
  tileNarrow: { width: "47%" },
  name: { fontSize: font.title, fontWeight: "700", color: c.text },
  status: { fontSize: font.small, fontWeight: "600", color: c.text },
  footer: { gap: 2 },
  detail: { fontSize: font.small, color: c.textMuted },
  amount: {
    fontSize: font.body,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
}));

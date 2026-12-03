import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { floorState, type TableState } from "../pos/tables";
import { usePos, useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { TableSheet } from "../tables/TableSheet";
import { TableTile } from "../tables/TableTile";
import { Button, Chip, Loading, PageScrollView, Screen, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space, WIDE_BREAKPOINT } from "../ui/theme";

export default function TablesRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <Tables />;
}

/** The floor plan (ADR 0025): every table's status, live from the other devices. */
function Tables() {
  const shared = useShared();
  const { t, ctx, dataVersion, floor, setCurrentOrderId, setPendingTable, staff, guest } =
    useReadyPos();
  const router = useRouter();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  // Minutes since seating move on by themselves.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((value) => value + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  // dataVersion, floor and tick are reload signals.
  const { value, reload } = useAsync(() => floorState(ctx), [ctx, dataVersion, floor, tick]);
  const [areaId, setAreaId] = useState<string | null>(null);
  const [chosen, setChosen] = useState<TableState | null>(null);

  if (!value) return <Loading />;
  const { areas } = value.floor;
  const shown = value.tables.filter((state) => areaId === null || state.table.areaId === areaId);

  const startOrder = (state: TableState) => {
    setCurrentOrderId(null);
    setPendingTable({ tableId: state.table.id, name: state.table.name });
    router.back();
  };
  const choose = (state: TableState) => {
    if (state.status === "free") return startOrder(state);
    const [only] = state.orders;
    if (state.orders.length === 1 && only) {
      setPendingTable(null);
      setCurrentOrderId(only.id);
      router.back();
      return;
    }
    setChosen(state);
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={shared.title}>{t("tables.title")}</Text>
        <View style={styles.headerActions}>
          {guest?.available ? (
            <Button
              label={t("qr.button", { count: guest.waiting.length })}
              variant={guest.waiting.length > 0 ? "primary" : "secondary"}
              onPress={() => router.push("/guest")}
            />
          ) : null}
          <Button label={t("common.done")} variant="ghost" onPress={() => router.back()} />
        </View>
      </View>
      {areas.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.areasRow}
          contentContainerStyle={styles.areas}
          testID="areas"
        >
          <Chip
            label={t("tables.allAreas")}
            selected={areaId === null}
            onPress={() => setAreaId(null)}
          />
          {areas.map((area) => (
            <Chip
              key={area.id}
              label={area.name}
              selected={areaId === area.id}
              onPress={() => setAreaId(area.id)}
            />
          ))}
        </ScrollView>
      ) : null}
      <PageScrollView contentContainerStyle={styles.grid} testID="floor">
        {value.tables.length === 0 ? (
          <View style={styles.empty}>
            <Text style={shared.subtitle}>{t("tables.empty")}</Text>
            {staff.role !== "cashier" ? (
              <Button
                label={t("tables.setUp")}
                variant="secondary"
                onPress={() => router.push("/settings?section=tables")}
              />
            ) : null}
          </View>
        ) : null}
        {shown.map((state) => (
          <TableTile key={state.table.id} state={state} wide={wide} onPress={() => choose(state)} />
        ))}
      </PageScrollView>
      <TableSheet
        state={chosen}
        onClose={() => setChosen(null)}
        onOrder={(orderId) => {
          setChosen(null);
          setPendingTable(null);
          setCurrentOrderId(orderId);
          router.back();
        }}
        onNewOrder={(state) => {
          setChosen(null);
          startOrder(state);
        }}
        onFreed={() => {
          setChosen(null);
          reload();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.lg,
    paddingBottom: space.sm,
  },
  headerActions: { flexDirection: "row", gap: space.sm },
  // A horizontal scroll view grows like any other: on wide screens it took a share of the
  // height beside the grid's, and the chips stretched to fill it.
  areasRow: { flexGrow: 0, flexShrink: 0 },
  areas: {
    gap: space.sm,
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.md,
    padding: space.lg,
  },
  empty: { gap: space.md, alignItems: "flex-start", maxWidth: 480 },
});

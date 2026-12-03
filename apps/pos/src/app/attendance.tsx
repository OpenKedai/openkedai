import type { AttendanceSession } from "@openkedai/core";
import { day } from "@openkedai/escpos";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { DayList } from "../attendance/DayList";
import { FixSheet } from "../attendance/FixSheet";
import { attendanceOn, clock, clockTime, localDay } from "../pos/attendance";
import { usePos, useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { useClock, useStaff } from "../state/use-clock";
import { Button, Loading, PageScrollView, Screen, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export default function AttendanceRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <AttendanceScreen />;
}

/**
 * Hours (ADR 0034): clock in or out, and see who worked on a day. Owners and managers fix
 * missing or wrong clock times here (in single-device mode there is no back office).
 */
function AttendanceScreen() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, staff, dataVersion } = useReadyPos();
  const router = useRouter();
  const me = useClock();
  const { members, names } = useStaff();
  const [offset, setOffset] = useState(0);
  const date = localDay(ctx, offset);
  const { value, reload } = useAsync(() => attendanceOn(ctx, date), [ctx, date, dataVersion]);
  const [fixing, setFixing] = useState<{ session?: AttendanceSession } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const manages = staff.role !== "cashier";
  const done = () => (router.canGoBack() ? router.back() : router.replace("/register"));

  const press = async (kind: "in" | "out") => {
    try {
      await clock(ctx, staff.id, staff.id, kind);
      await Promise.all([me.reload(), reload()]);
      setError(null);
    } catch (caught) {
      setError(t("common.error", { message: String(caught) }));
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={shared.title}>{t("attendance.title")}</Text>
        <Button label={t("common.done")} variant="ghost" onPress={done} testID="hours-done" />
      </View>
      <PageScrollView contentContainerStyle={styles.page}>
        <View style={styles.card}>
          <Text style={styles.status}>
            {me.session?.in
              ? t("attendance.in", { name: staff.name, time: clockTime(me.session.in.at) })
              : t("attendance.out", { name: staff.name })}
          </Text>
          <Button
            label={me.session ? t("attendance.clockOut") : t("attendance.clockIn")}
            variant={me.session ? "secondary" : "primary"}
            onPress={() => press(me.session ? "out" : "in")}
            testID={me.session ? "clock-out" : "clock-in"}
          />
        </View>
        {error ? <Text style={shared.error}>{error}</Text> : null}
        <View style={styles.days}>
          <Button
            label={t("attendance.previous")}
            variant="secondary"
            size="small"
            onPress={() => setOffset(offset - 1)}
            testID="previous-day"
          />
          <Text style={styles.date}>{day(date)}</Text>
          <Button
            label={t("attendance.next")}
            variant="secondary"
            size="small"
            disabled={offset >= 0}
            onPress={() => setOffset(offset + 1)}
          />
        </View>
        {value ? (
          <DayList
            days={value.days}
            names={names}
            onFix={manages ? (session) => setFixing({ session }) : undefined}
          />
        ) : (
          <Loading />
        )}
        {manages ? (
          <Button
            label={t("office.attendance.newTime")}
            variant="secondary"
            onPress={() => setFixing({})}
            testID="add-time"
          />
        ) : null}
      </PageScrollView>
      <FixSheet
        visible={fixing !== null}
        date={date}
        session={fixing?.session}
        members={members}
        names={names}
        onClose={() => setFixing(null)}
        onSaved={async () => {
          setFixing(null);
          await Promise.all([me.reload(), reload()]);
        }}
      />
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.lg,
    paddingBottom: 0,
  },
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 720, alignSelf: "center" },
  card: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  status: { fontSize: font.large, color: c.text },
  days: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  date: { fontSize: font.large, fontWeight: "700", color: c.text },
}));

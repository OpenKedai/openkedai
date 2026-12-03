import type { AttendanceDay, AttendanceSession } from "@openkedai/core";
import { View } from "react-native";
import { clockTime, hoursAndMinutes } from "../pos/attendance";
import { usePos } from "../state/pos-provider";
import { Button, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

type Props = {
  days: readonly AttendanceDay[];
  names: Record<string, string>;
  /** Owners and managers fix a session; absent for other staff. */
  onFix?: (session: AttendanceSession) => void;
};

/** One day's hours, by staff member: each session's times, what's missing, and the total. */
export function DayList({ days, names, onFix }: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t } = usePos();
  if (days.length === 0) return <Text style={shared.subtitle}>{t("attendance.empty")}</Text>;
  return (
    <View style={styles.list}>
      {days.map((day) => (
        <View key={day.staffId} style={styles.day} testID="attendance-day">
          <View style={styles.dayHeader}>
            <Text style={styles.name}>{names[day.staffId] ?? day.staffId}</Text>
            <Text style={styles.total}>
              {t("attendance.duration", hoursAndMinutes(day.minutes))}
            </Text>
          </View>
          {day.sessions.map((session) => (
            <View key={(session.in ?? session.out)?.eventId} style={styles.session}>
              <View style={styles.sessionText}>
                <Text style={styles.times}>
                  {session.in ? clockTime(session.in.at) : "—"} –{" "}
                  {session.out ? clockTime(session.out.at) : "—"}
                </Text>
                {session.status === "complete" ? null : (
                  <Text
                    style={[styles.flag, session.status !== "open" && styles.problem]}
                    testID={`session-${session.status}`}
                  >
                    {t(`attendance.status.${session.status}`)}
                  </Text>
                )}
                {[session.in, session.out].map((punch) =>
                  punch?.correction ? (
                    <Text key={punch.eventId} style={shared.subtitle}>
                      {t("attendance.corrected", {
                        name: names[punch.by] ?? punch.by,
                        reason: punch.correction.reason,
                      })}
                    </Text>
                  ) : null,
                )}
              </View>
              {onFix ? (
                <Button
                  label={t("attendance.fix")}
                  variant="secondary"
                  size="small"
                  onPress={() => onFix(session)}
                />
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  list: { gap: space.md },
  day: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  dayHeader: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  name: { fontSize: font.large, fontWeight: "700", color: c.text, flexShrink: 1 },
  total: { fontSize: font.large, color: c.text, fontVariant: ["tabular-nums"] },
  session: { flexDirection: "row", alignItems: "center", gap: space.md },
  sessionText: { flex: 1, gap: 2 },
  times: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  flag: { fontSize: font.small, color: c.success, fontWeight: "600" },
  problem: { color: c.danger },
}));

import type { AttendanceSession } from "@openkedai/core";
import type { StaffMember } from "@openkedai/db";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  type CorrectionInput,
  clockTime,
  correctAttendance,
  timeAfter,
  timeOn,
} from "../pos/attendance";
import { useReadyPos } from "../state/pos-provider";
import {
  Button,
  Chip,
  Field,
  Segmented,
  Sheet,
  SheetScrollView,
  useShared,
} from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";

type Props = {
  visible: boolean;
  /** The day shown, for a new clock time. */
  date: string;
  /** The session being fixed; absent to add a missed time for anyone. */
  session?: AttendanceSession;
  members: readonly StaffMember[];
  names: Record<string, string>;
  onClose: () => void;
  onSaved: () => void;
};

/**
 * Owners and managers fix a clock-in or clock-out (ADR 0034): type the right time to add or move
 * it, or remove a wrong one. Each fix is a new event with a reason; nothing is edited.
 */
export function FixSheet({ visible, date, session, members, names, onClose, onSaved }: Props) {
  const shared = useShared();
  const { t, ctx, staff } = useReadyPos();
  const [memberId, setMemberId] = useState("");
  const [kind, setKind] = useState<"in" | "out">("in");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const current = session?.[kind];

  useEffect(() => {
    if (!visible) return;
    const first = session && !session.out ? "out" : "in";
    setKind(first);
    setMemberId(session?.staffId ?? "");
    setTime("");
    setReason("");
    setError(null);
  }, [visible, session]);

  useEffect(() => {
    setTime(current ? clockTime(current.at) : "");
  }, [current]);

  const save = async (remove: boolean) => {
    const staffMemberId = session?.staffId ?? memberId;
    const start = kind === "out" ? session?.in?.at : undefined;
    const at = start ? timeAfter(start, time) : timeOn(session?.date ?? date, time);
    if (!remove && !at) return setError(t("attendance.badTime"));
    const input: CorrectionInput = {
      staffMemberId,
      reason,
      ...(current && { remove: current.eventId }),
      ...(!remove && at && { add: { kind, at } }),
    };
    try {
      await correctAttendance(ctx, staff, input);
      onSaved();
    } catch (caught) {
      setError(t("common.error", { message: String(caught) }));
    }
  };

  const who = session ? (names[session.staffId] ?? session.staffId) : "";
  const unchanged = current !== undefined && clockTime(current.at) === time.trim();
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Text style={shared.title}>
        {session
          ? t("office.attendance.fixTitle", { name: who, date: session.date })
          : t("office.attendance.newTime")}
      </Text>
      <Text style={shared.subtitle}>{t("attendance.fixHint")}</Text>
      {session ? null : (
        <SheetScrollView horizontal contentContainerStyle={styles.chips}>
          {members.map((member) => (
            <Chip
              key={member.id}
              label={member.name}
              selected={memberId === member.id}
              onPress={() => setMemberId(member.id)}
            />
          ))}
        </SheetScrollView>
      )}
      <Segmented
        options={[
          { value: "in", label: t("office.attendance.addIn") },
          { value: "out", label: t("office.attendance.addOut") },
        ]}
        value={kind}
        onChange={setKind}
        testID="fix-kind"
      />
      <Field
        label={t("attendance.time")}
        value={time}
        onChangeText={setTime}
        keyboardType="numbers-and-punctuation"
        testID="fix-time"
      />
      <Field
        label={t("attendance.reason")}
        value={reason}
        onChangeText={setReason}
        testID="fix-reason"
      />
      {error ? <Text style={shared.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        {current ? (
          <Button
            label={t("office.attendance.remove", { time: clockTime(current.at) })}
            variant="danger"
            disabled={!reason.trim()}
            onPress={() => save(true)}
            style={styles.action}
          />
        ) : null}
        <Button
          label={t("attendance.save")}
          disabled={!reason.trim() || unchanged || (!session && !memberId)}
          onPress={() => save(false)}
          style={styles.action}
          testID="fix-save"
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { gap: space.sm },
  actions: { flexDirection: "row", gap: space.md, flexWrap: "wrap" },
  action: { flexGrow: 1 },
});

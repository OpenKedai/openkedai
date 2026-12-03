import {
  createStaff,
  isValidPin,
  listStaff,
  type StaffMember,
  type StaffRole,
  updateStaff,
} from "@openkedai/db";
import { useRef, useState } from "react";
import { View } from "react-native";
import { clockInRequired, setClockInRequired } from "../pos/attendance";
import { scopeOf } from "../pos/context";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Field, Segmented, Sheet, ToggleRow, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text, type TextInputRef } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { Section } from "./MenuPanel";

const ROLES: StaffRole[] = ["owner", "manager", "cashier"];

/** Staff and their PINs. Owners and managers can change settings; cashiers can only sell. */
export function StaffPanel() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, syncNow } = useReadyPos();
  const { value: members, reload } = useAsync(() => listStaff(ctx.db, scopeOf(ctx)), [ctx]);
  const [editing, setEditing] = useState<StaffMember | "new" | null>(null);
  const clock = useAsync(() => clockInRequired(ctx), [ctx]);

  return (
    <View style={styles.panel}>
      <ToggleRow
        label={t("settings.clockInRequired")}
        value={clock.value ?? false}
        onChange={async (on) => {
          await setClockInRequired(ctx, on);
          await clock.reload();
        }}
        testID="clock-in-required"
      />
      <Text style={shared.subtitle}>{t("settings.clockInRequiredHint")}</Text>
      <Section title={t("settings.staff")} action={t("staff.add")} onAdd={() => setEditing("new")}>
        {(members ?? []).map((member) => (
          <Tap
            key={member.id}
            accessibilityRole="button"
            onPress={() => setEditing(member)}
            style={styles.item}
          >
            <Text style={styles.name}>{member.name}</Text>
            <Text style={shared.subtitle}>{t(`staff.role.${member.role}`)}</Text>
          </Tap>
        ))}
      </Section>
      {editing ? (
        <StaffForm
          member={editing === "new" ? null : editing}
          onCancel={() => setEditing(null)}
          onDone={async () => {
            setEditing(null);
            syncNow(); // staff go to the hub with the catalog
            await reload();
          }}
        />
      ) : null}
    </View>
  );
}

function StaffForm({
  member,
  onDone,
  onCancel,
}: {
  member: StaffMember | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx } = useReadyPos();
  const [name, setName] = useState(member?.name ?? "");
  const [role, setRole] = useState<StaffRole>(member?.role ?? "cashier");
  const [pin, setPin] = useState("");
  const pinField = useRef<TextInputRef>(null);
  const [error, setError] = useState<string | null>(null);
  const pinOk = member ? pin === "" || isValidPin(pin) : isValidPin(pin);

  async function save() {
    try {
      if (member) {
        await updateStaff(ctx.db, scopeOf(ctx), member.id, {
          name: name.trim(),
          role,
          ...(pin && { pin }),
        });
      } else {
        await createStaff(ctx.db, scopeOf(ctx), { name: name.trim(), role, pin });
      }
      onDone();
    } catch (caught) {
      setError(
        caught instanceof Error && /PIN/.test(caught.message)
          ? t("staff.pinInUse")
          : String(caught),
      );
    }
  }

  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>{member ? member.name : t("staff.add")}</Text>
      <Field
        label={t("settings.name")}
        value={name}
        onChangeText={setName}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => pinField.current?.focus()}
        testID="staff-name"
      />
      <Segmented
        options={ROLES.map((value) => ({ value, label: t(`staff.role.${value}`) }))}
        value={role}
        onChange={setRole}
        testID="staff-role"
      />
      <Field
        ref={pinField}
        label={member ? t("staff.newPin") : t("staff.pin")}
        value={pin}
        onChangeText={(text) => setPin(text.replace(/\D/g, ""))}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={8}
        returnKeyType="done"
        error={pin !== "" && !isValidPin(pin) ? t("setup.error.pin") : error}
        testID="staff-pin"
      />
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onCancel}
          style={styles.action}
        />
        <Button
          label={t("settings.save")}
          disabled={!name.trim() || !pinOk}
          onPress={save}
          style={styles.action}
          testID="staff-save"
        />
      </View>
      {member ? (
        <Button
          label={t("menu.archive")}
          variant="dangerGhost"
          onPress={async () => {
            await updateStaff(ctx.db, scopeOf(ctx), member.id, { archived: true });
            onDone();
          }}
        />
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.md },
  item: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.md,
    borderBottomWidth: 1,
    borderBottomColor: c.surfaceMuted,
  },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
}));

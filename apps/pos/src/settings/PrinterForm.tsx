import { defaultProfile, type PrinterProfile } from "@openkedai/escpos";
import type { PrinterConfig, PrinterConnection, PrinterRole } from "@openkedai/printer";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import {
  Button,
  Field,
  Segmented,
  Sheet,
  SheetScrollView,
  ToggleRow,
  useShared,
} from "../ui/components";
import { Text, type TextInputRef } from "../ui/text";
import { space } from "../ui/theme";

type Props = {
  printer: PrinterConfig | null;
  onCancel: () => void;
  onSave: (config: Omit<PrinterConfig, "id"> & { id?: string }) => void;
  onDelete: (id: string) => void;
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Add or edit a printer. Paper width sets sensible defaults; every setting can still be changed. */
export function PrinterForm({ printer, onCancel, onSave, onDelete }: Props) {
  const shared = useShared();
  const { t, sunmi } = useReadyPos();
  const [name, setName] = useState(printer?.name ?? "");
  const [kind, setKind] = useState<PrinterConnection["kind"]>(
    printer?.connection.kind ?? "network",
  );
  const [host, setHost] = useState(
    printer?.connection.kind === "network" ? printer.connection.host : "",
  );
  const [port, setPort] = useState(
    printer?.connection.kind === "network" ? String(printer.connection.port) : "9100",
  );
  const [profile, setProfile] = useState<PrinterProfile>(printer?.profile ?? defaultProfile(80));
  const [columns, setColumns] = useState(String(profile.columns));
  const [roles, setRoles] = useState<PrinterRole[]>(printer?.roles ?? ["receipt"]);
  const [enabled, setEnabled] = useState(printer?.enabled ?? true);
  const hostField = useRef<TextInputRef>(null);
  const portField = useRef<TextInputRef>(null);

  const portNumber = Number.parseInt(port, 10);
  const columnCount = Number.parseInt(columns, 10);
  const hostOk = kind === "sunmi" || IPV4.test(host.trim()) || /^[\w.-]+\.local$/.test(host.trim());
  const portOk = kind === "sunmi" || (portNumber >= 1 && portNumber <= 65535);
  const columnsOk = columnCount >= 16 && columnCount <= 96;
  const valid = name.trim() !== "" && hostOk && portOk && columnsOk && roles.length > 0;

  const setPaper = (paperWidth: 58 | 80) => {
    const next = { ...defaultProfile(paperWidth), openDrawer: profile.openDrawer };
    setProfile(next);
    setColumns(String(next.columns));
  };
  const toggleRole = (role: PrinterRole, on: boolean) =>
    setRoles((current) =>
      on ? [...current.filter((r) => r !== role), role] : current.filter((r) => r !== role),
    );

  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>{printer ? printer.name : t("printers.add")}</Text>
      <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Field
          label={t("settings.name")}
          value={name}
          onChangeText={setName}
          returnKeyType={kind === "network" ? "next" : "done"}
          submitBehavior={kind === "network" ? "submit" : "blurAndSubmit"}
          onSubmitEditing={() => (kind === "network" ? hostField.current?.focus() : undefined)}
          testID="printer-name"
        />
        {sunmi || kind === "sunmi" ? (
          <>
            <Text style={shared.label}>{t("printers.type")}</Text>
            <Segmented
              options={[
                { value: "network", label: t("printers.type.network") },
                { value: "sunmi", label: t("printers.type.sunmi") },
              ]}
              value={kind}
              onChange={setKind}
            />
          </>
        ) : null}
        {kind === "network" ? (
          <View style={styles.pair}>
            <View style={styles.wide}>
              <Field
                ref={hostField}
                label={t("printers.host")}
                value={host}
                onChangeText={setHost}
                keyboardType="numbers-and-punctuation"
                autoCapitalize="none"
                placeholder="192.168.1.50"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => portField.current?.focus()}
                testID="printer-host"
                error={host && !hostOk ? t("printers.error.host") : null}
              />
            </View>
            <View style={styles.narrow}>
              <Field
                ref={portField}
                label={t("printers.port")}
                value={port}
                onChangeText={(text) => setPort(text.replace(/\D/g, ""))}
                keyboardType="number-pad"
                returnKeyType="done"
                error={portOk ? null : t("printers.error.port")}
                testID="printer-port"
              />
            </View>
          </View>
        ) : null}
        <Text style={shared.label}>{t("printers.paper")}</Text>
        <Segmented
          options={[
            { value: "80", label: t("printers.paperWidth", { width: 80 }) },
            { value: "58", label: t("printers.paperWidth", { width: 58 }) },
          ]}
          value={String(profile.paperWidth) as "58" | "80"}
          onChange={(value) => setPaper(value === "58" ? 58 : 80)}
        />
        <Field
          label={t("printers.columns")}
          value={columns}
          onChangeText={(text) => setColumns(text.replace(/\D/g, ""))}
          keyboardType="number-pad"
          error={columnsOk ? null : t("printers.error.columns")}
        />
        <Text style={shared.label}>{t("printers.cut")}</Text>
        <Segmented
          options={(["partial", "full", "none"] as const).map((value) => ({
            value,
            label: t(`printers.cut.${value}`),
          }))}
          value={profile.cut}
          onChange={(cut) => setProfile({ ...profile, cut })}
        />
        <Text style={shared.label}>{t("printers.qr")}</Text>
        <Segmented
          options={(["image", "native", "none"] as const).map((value) => ({
            value,
            label: t(`printers.qr.${value}`),
          }))}
          value={profile.qr}
          onChange={(qr) => setProfile({ ...profile, qr })}
        />
        <Text style={shared.label}>{t("printers.barcode")}</Text>
        <Segmented
          options={(["image", "native"] as const).map((value) => ({
            value,
            label: t(`printers.barcode.${value}`),
          }))}
          value={profile.barcode}
          onChange={(barcode) => setProfile({ ...profile, barcode })}
          testID="printer-barcode"
        />
        <Text style={shared.label}>{t("printers.chinese")}</Text>
        <Segmented
          options={(["image", "native"] as const).map((value) => ({
            value,
            label: t(`printers.chinese.${value}`),
          }))}
          value={profile.chinese}
          onChange={(chinese) => setProfile({ ...profile, chinese })}
        />
        <Text style={shared.muted}>{t("printers.chinese.hint")}</Text>
        <ToggleRow
          label={t("printers.drawer")}
          value={profile.openDrawer}
          onChange={(openDrawer) => setProfile({ ...profile, openDrawer })}
        />
        <Text style={shared.label}>{t("printers.roles")}</Text>
        <ToggleRow
          label={t("printers.role.receipt")}
          value={roles.includes("receipt")}
          onChange={(on) => toggleRole("receipt", on)}
        />
        <ToggleRow
          label={t("printers.role.kitchen")}
          value={roles.includes("kitchen")}
          onChange={(on) => toggleRole("kitchen", on)}
          testID="printer-role-kitchen"
        />
        <ToggleRow label={t("printers.enabled")} value={enabled} onChange={setEnabled} />
      </SheetScrollView>
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onCancel}
          style={styles.action}
        />
        <Button
          label={t("settings.save")}
          disabled={!valid}
          onPress={() =>
            onSave({
              ...(printer && { id: printer.id }),
              name: name.trim(),
              connection:
                kind === "network"
                  ? { kind, host: host.trim(), port: portNumber }
                  : { kind: "sunmi" },
              profile: { ...profile, columns: columnCount },
              roles,
              enabled,
            })
          }
          style={styles.action}
          testID="printer-save"
        />
      </View>
      {printer ? (
        <Button
          label={t("printers.delete")}
          variant="dangerGhost"
          onPress={() => onDelete(printer.id)}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingBottom: space.md },
  pair: { flexDirection: "row", gap: space.md },
  wide: { flex: 3 },
  narrow: { flex: 1, minWidth: 90 },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});

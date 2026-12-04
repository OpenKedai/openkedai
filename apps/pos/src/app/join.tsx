import { formatPairingCode, parsePairingLink } from "@openkedai/sync";
import { useCameraPermissions } from "expo-camera";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { PAIRING_SCAN_TYPES } from "../pos/camera-scan";
import { hubErrorMessage } from "../pos/hub-messages";
import { NearbyHubs } from "../settings/hub/NearbyHubs";
import { usePos } from "../state/pos-provider";
import { CodeScanner } from "../ui/CodeScanner";
import { Button, Field, Screen, useShared } from "../ui/components";
import { Text, type TextInputRef } from "../ui/text";
import { radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** Joins a hub as a new device (ADR 0019): scan the pairing QR or type the address and code. */
export default function Join() {
  const styles = useStyles();
  const shared = useShared();
  const { t, joinHub } = usePos();
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState("");
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The keyboard's Next key walks the fields; Done on the last one joins.
  const codeField = useRef<TextInputRef>(null);
  const nameField = useRef<TextInputRef>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const canScan = Platform.OS !== "web";

  async function startScan() {
    const granted = permission?.granted || (await requestPermission()).granted;
    if (!granted) return setError(t("join.cameraDenied"));
    setError(null);
    setScanning(true);
  }

  function scanned(data: string) {
    const pairing = parsePairingLink(data);
    if (!pairing) return;
    setScanning(false);
    setLink(data);
    setAddress(pairing.addresses[0] ?? "");
    setCode(formatPairingCode(pairing.code));
    setMessage(t("join.scanned"));
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      // The screens start over at the PIN pad once the device has joined (useStartOver).
      await joinHub({ address, code: link ?? code, deviceName });
    } catch (caught) {
      setError(hubErrorMessage(t, caught, "join"));
      setBusy(false);
    }
  }

  return (
    <Screen scroll>
      <View style={styles.page}>
        <Text style={shared.title}>{t("join.title")}</Text>
        <Text style={shared.subtitle}>{t("join.intro")}</Text>
        {scanning ? (
          <View style={styles.camera} testID="join-camera">
            <CodeScanner
              style={StyleSheet.absoluteFill}
              types={PAIRING_SCAN_TYPES}
              onCode={({ data }) => scanned(data)}
            />
          </View>
        ) : null}
        {canScan ? (
          <Button
            label={scanning ? t("common.cancel") : t("join.scan")}
            variant="secondary"
            onPress={() => (scanning ? setScanning(false) : void startScan())}
            testID="join-scan"
          />
        ) : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}
        {link ? null : (
          <NearbyHubs
            t={t}
            onPick={(url) => {
              setAddress(url);
              setLink(null);
            }}
          />
        )}
        <Field
          label={t("join.address")}
          placeholder={t("join.addressHint")}
          value={address}
          onChangeText={(text) => {
            setAddress(text);
            setLink(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => codeField.current?.focus()}
          keyboardType="url"
          testID="join-address"
        />
        <Field
          ref={codeField}
          label={t("join.code")}
          value={code}
          onChangeText={(text) => {
            setCode(text);
            setLink(null);
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => nameField.current?.focus()}
          testID="join-code"
        />
        <Field
          ref={nameField}
          label={t("join.deviceName")}
          placeholder={t("join.deviceNameHint")}
          value={deviceName}
          onChangeText={setDeviceName}
          returnKeyType="done"
          onSubmitEditing={() => {
            if (!busy && (link || (address.trim() && code.trim()))) void submit();
          }}
          testID="join-device-name"
        />
        {error ? <Text style={shared.error}>{error}</Text> : null}
        <Button
          label={t("join.submit")}
          onPress={submit}
          disabled={busy || (!link && (!address.trim() || !code.trim()))}
          testID="join-submit"
        />
        <Button
          label={t("join.newShop")}
          variant="ghost"
          onPress={() => router.dismissTo("/setup")}
        />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  page: { width: "100%", maxWidth: 520, alignSelf: "center", gap: space.lg },
  camera: {
    height: 300,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: c.camera,
  },
  message: { color: c.success, fontWeight: "600" },
}));

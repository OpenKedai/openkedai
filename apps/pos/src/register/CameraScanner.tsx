import { useCameraPermissions } from "expo-camera";
import { StyleSheet, View } from "react-native";
import { type CameraSighting, GOODS_SCAN_TYPES } from "../pos/camera-scan";
import { usePos } from "../state/pos-provider";
import { CodeScanner } from "../ui/CodeScanner";
import { Button } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * The rear camera reading barcodes, as a strip over the products. Every frame with a code calls
 * `onCode`; `acceptCameraSighting` (through the screen's hook) counts each sighting once. Never
 * rendered on the web build, which has no camera here.
 */
export function CameraScanner({
  onCode,
  height,
}: {
  onCode: (sighting: CameraSighting) => void;
  height: number;
}) {
  const styles = useStyles();
  const { t } = usePos();
  return (
    <View style={[styles.strip, { height }]} testID="camera-scanner">
      <CodeScanner style={StyleSheet.absoluteFill} types={GOODS_SCAN_TYPES} onCode={onCode} />
      <View style={styles.aim} pointerEvents="none" />
      <Text style={styles.hint}>{t("register.scanHint")}</Text>
    </View>
  );
}

/** Scan / Stop scanning, asking for the camera the first time. */
export function ScanButton({
  scanning,
  onScanning,
  small,
  onDenied,
}: {
  scanning: boolean;
  onScanning: (on: boolean) => void;
  small: boolean;
  onDenied: () => void;
}) {
  const { t } = usePos();
  const [permission, requestPermission] = useCameraPermissions();
  return (
    <Button
      label={t(scanning ? "register.scanStop" : "register.scan")}
      variant={scanning ? "primary" : "secondary"}
      size={small ? "small" : "normal"}
      onPress={async () => {
        if (scanning) return onScanning(false);
        const granted = permission?.granted || (await requestPermission()).granted;
        if (granted) onScanning(true);
        else onDenied();
      }}
      testID="register-scan"
    />
  );
}

const useStyles = makeStyles((c) => ({
  strip: {
    marginHorizontal: space.md,
    marginTop: space.sm,
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: c.camera,
    alignItems: "center",
    justifyContent: "center",
  },
  aim: {
    width: "70%",
    height: 2,
    backgroundColor: c.primary,
    opacity: 0.9,
  },
  // On its own dark pill: straight on the picture, light text is lost over a light subject.
  hint: {
    position: "absolute",
    bottom: space.sm,
    fontSize: font.small,
    color: c.onCamera,
    backgroundColor: c.camera,
    borderRadius: radius.md,
    overflow: "hidden",
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
}));

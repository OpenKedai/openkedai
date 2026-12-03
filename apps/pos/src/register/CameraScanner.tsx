import { CameraView, useCameraPermissions } from "expo-camera";
import { StyleSheet, View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Button } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** The barcodes shops' goods carry (ADR 0038): EAN-13, EAN-8, UPC-A and Code 128. */
const BARCODE_TYPES = ["ean13", "ean8", "upc_a", "code128"] as const;

/**
 * The rear camera reading barcodes, as a strip over the products. Every frame with a code calls
 * `onCode`; `acceptCameraScan` (through the register's hook) counts each sighting once. Never
 * rendered on the web build, which has no camera here.
 */
export function CameraScanner({
  onCode,
  height,
}: {
  onCode: (code: string) => void;
  height: number;
}) {
  const styles = useStyles();
  const { t } = usePos();
  return (
    <View style={[styles.strip, { height }]} testID="camera-scanner">
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
        onBarcodeScanned={({ data }) => onCode(data)}
      />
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
  hint: {
    position: "absolute",
    bottom: space.sm,
    fontSize: font.small,
    color: c.onCamera,
  },
}));

import { CameraView } from "expo-camera";
import type { CodeScannerProps } from "./code-scanner-props";

/**
 * The back camera reading codes: expo-camera on iOS (and the web build, which never shows it).
 * Android has its own file, `CodeScanner.android.tsx` (ADR 0043). Asking for the camera stays with
 * the screens, through expo-camera's `useCameraPermissions` on every platform.
 */
export function CodeScanner({ types, onCode, style }: CodeScannerProps) {
  return (
    <CameraView
      style={style}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes: [...types] }}
      // expo-camera gives no frame time: the screens count by arrival time here.
      onBarcodeScanned={({ data }) => onCode({ data })}
    />
  );
}

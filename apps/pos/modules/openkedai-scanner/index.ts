import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";

/** A code the camera read: its text and its type, in expo-camera's names ("qr", "ean13", …). */
export type ScannedCode = { data: string; type: string };

export type ScannerViewProps = ViewProps & {
  /** The types to read; others are ignored. */
  barcodeTypes: readonly string[];
  /** Every frame with a code, as expo-camera's `onBarcodeScanned`. */
  onCode: (event: NativeSyntheticEvent<ScannedCode>) => void;
};

/**
 * The back camera reading QR codes and barcodes on Android with ZXing, on the device (ADR 0043).
 * Android only: iOS and the web keep expo-camera's `CameraView`. Import it only from `.android`
 * files, so the other platforms never look it up.
 */
export const ScannerView: ComponentType<ScannerViewProps> =
  requireNativeView<ScannerViewProps>("OpenKedaiScanner");

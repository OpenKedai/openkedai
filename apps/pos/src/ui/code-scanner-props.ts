import type { StyleProp, ViewStyle } from "react-native";
import type { ScanType } from "../pos/camera-scan";

export type CodeScannerProps = {
  /** The types to read; others are ignored. */
  types: readonly ScanType[];
  /** Every frame with a code in view; `acceptCameraScan` or the screen counts it once. */
  onCode: (data: string) => void;
  style?: StyleProp<ViewStyle>;
};

import type { StyleProp, ViewStyle } from "react-native";
import type { CameraSighting, ScanType } from "../pos/camera-scan";

export type CodeScannerProps = {
  /** The types to read; others are ignored. */
  types: readonly ScanType[];
  /**
   * Every frame with a code in view, with the frame's time where the platform gives one
   * (Android); `acceptCameraSighting` or the screen counts it once.
   */
  onCode: (sighting: CameraSighting) => void;
  style?: StyleProp<ViewStyle>;
};

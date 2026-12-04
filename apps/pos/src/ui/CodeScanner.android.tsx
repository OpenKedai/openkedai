import { ScannerView } from "../../modules/openkedai-scanner";
import type { CodeScannerProps } from "./code-scanner-props";

/**
 * The back camera reading codes on Android: the `openkedai-scanner` module's CameraX view, which
 * decodes with ZXing on the device instead of Google's ML Kit (ADR 0043). Same props and the same
 * calls as `CodeScanner.tsx`, which iOS uses.
 */
export function CodeScanner({ types, onCode, style }: CodeScannerProps) {
  return (
    <ScannerView
      style={style}
      barcodeTypes={types}
      onCode={({ nativeEvent: { data, monotonicFrameMs } }) => onCode({ data, monotonicFrameMs })}
    />
  );
}

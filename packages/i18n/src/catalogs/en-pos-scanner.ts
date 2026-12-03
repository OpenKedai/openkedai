/**
 * English messages for keyboard barcode scanners on the POS (M15 Part 3): Settings' scanner
 * section and its test line. Spread into `enRetail`, so they are POS keys too.
 */
export const enPosScanner = {
  "settings.scanner": "Scanner",
  "scanner.intro":
    "A barcode scanner that types like a keyboard (USB or Bluetooth) adds items at the register with nothing selected. Most work as they come.",
  "scanner.enabled": "Use a keyboard scanner",
  "scanner.terminator": "Each code ends with",
  "scanner.terminator.enter": "Enter",
  "scanner.terminator.tab": "Tab",
  "scanner.terminator.none": "Nothing",
  "scanner.speed": "Time between keys",
  "scanner.speed.value": "{ms} ms",
  "scanner.speedHint":
    "Raise it if scanned codes land in the search instead of adding items (some Bluetooth scanners).",
  "scanner.prefix": "Remove before the code",
  "scanner.suffix": "Remove after the code",
  "scanner.affixHint": "Only if the scanner adds characters before or after each code.",
  "scanner.test": "Test the scanner",
  "scanner.testHint": "Scan a barcode now, with no field selected.",
  "scanner.waiting": "Nothing scanned yet.",
  "scanner.lastScan": "Read: {code}",
  "scanner.lastTyped": "Typed, not scanned: {text}",
  "scanner.lastDropped": "Cut off before its end key: {text}",
  "scanner.timing": "{keys} keys in {ms} ms, longest gap {gap} ms",
  "scanner.unavailable":
    "This version of the app can't read a keyboard scanner. Update it to use one.",
} as const;

export type PosScannerKey = keyof typeof enPosScanner;

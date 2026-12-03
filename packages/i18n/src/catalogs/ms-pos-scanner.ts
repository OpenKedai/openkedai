/** Malay messages for keyboard barcode scanners; keys and placeholders match `enPosScanner`. */
import type { PosScannerKey } from "./en-pos-scanner";

export const msPosScanner: Record<PosScannerKey, string> = {
  "settings.scanner": "Pengimbas",
  "scanner.intro":
    "Pengimbas kod bar yang menaip seperti papan kekunci (USB atau Bluetooth) menambah item di kaunter tanpa perlu memilih apa-apa. Kebanyakannya terus berfungsi.",
  "scanner.enabled": "Guna pengimbas papan kekunci",
  "scanner.terminator": "Setiap kod berakhir dengan",
  "scanner.terminator.enter": "Enter",
  "scanner.terminator.tab": "Tab",
  "scanner.terminator.none": "Tiada",
  "scanner.speed": "Masa antara kekunci",
  "scanner.speed.value": "{ms} ms",
  "scanner.speedHint":
    "Naikkan jika kod yang diimbas masuk ke carian dan bukan menambah item (sesetengah pengimbas Bluetooth).",
  "scanner.prefix": "Buang sebelum kod",
  "scanner.suffix": "Buang selepas kod",
  "scanner.affixHint": "Hanya jika pengimbas menambah aksara sebelum atau selepas setiap kod.",
  "scanner.test": "Uji pengimbas",
  "scanner.testHint": "Imbas kod bar sekarang, tanpa memilih mana-mana medan.",
  "scanner.waiting": "Belum ada imbasan.",
  "scanner.lastScan": "Dibaca: {code}",
  "scanner.lastTyped": "Ditaip, bukan diimbas: {text}",
  "scanner.lastDropped": "Terputus sebelum kekunci akhir: {text}",
  "scanner.timing": "{keys} kekunci dalam {ms} ms, jarak terpanjang {gap} ms",
  "scanner.unavailable":
    "Versi aplikasi ini tidak dapat membaca pengimbas papan kekunci. Kemas kini untuk menggunakannya.",
};

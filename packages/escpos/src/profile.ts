/**
 * What a printer can do. Defaults suit common 58 mm and 80 mm ESC/POS printers
 * (Xprinter, Epson TM-T82, Rongta, Gprinter, Sunmi); every field can be changed
 * per printer in Settings, because printers differ (ADR 0014).
 */
export type PrinterProfile = {
  /** Paper width in millimetres. */
  paperWidth: 58 | 80;
  /** Characters per line in the normal font: 32 on 58 mm, 48 on 80 mm (42 on some 80 mm models). */
  columns: number;
  /** Printable width in dots, for images: 384 on 58 mm, 576 on 80 mm (512 on some). */
  dots: number;
  /** How to cut after a receipt. Printers without a cutter use "none". */
  cut: "partial" | "full" | "none";
  /** Blank lines fed before cutting, so the last line clears the cutter. */
  feedBeforeCut: number;
  /**
   * How to print QR codes: as an image (works on almost every printer, the
   * default), with the printer's own `GS ( k` command (sharper, but not every
   * printer has it), or not at all.
   */
  qr: "image" | "native" | "none";
  /**
   * How to print Chinese characters (ADR 0021): as images (works on every
   * printer, the default) or with the printer's own font, which Chinese models
   * have (GBK/GB18030; sharper and faster).
   */
  chinese: "image" | "native";
  /**
   * How to print barcodes (ADR 0042): as an image (works on almost every printer, the default)
   * or with the printer's own `GS k` command (sharper and faster, but not every printer has it
   * or reads every symbology the same way).
   */
  barcode: "image" | "native";
  /** Code page to select with `ESC t n`; null sends nothing and prints plain ASCII. */
  codePage: number | null;
  /** Open the cash drawer (`ESC p`) after a cash receipt. */
  openDrawer: boolean;
};

export const PROFILE_80MM: PrinterProfile = {
  paperWidth: 80,
  columns: 48,
  dots: 576,
  cut: "partial",
  feedBeforeCut: 4,
  qr: "image",
  chinese: "image",
  barcode: "image",
  codePage: null,
  openDrawer: false,
};

export const PROFILE_58MM: PrinterProfile = {
  paperWidth: 58,
  columns: 32,
  dots: 384,
  cut: "none",
  feedBeforeCut: 4,
  qr: "image",
  chinese: "image",
  barcode: "image",
  codePage: null,
  openDrawer: false,
};

export function defaultProfile(paperWidth: 58 | 80): PrinterProfile {
  return paperWidth === 58 ? { ...PROFILE_58MM } : { ...PROFILE_80MM };
}

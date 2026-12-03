/**
 * @openkedai/escpos
 *
 * ESC/POS byte builder, receipt and kitchen-ticket layouts, and a decoder that
 * shows print jobs as readable text.
 */
export {
  barcodeBitmap,
  barcodeModules,
  moduleDotsFor,
  type Symbology,
  symbologyFor,
} from "./barcode";
export { type Align, type Bitmap, type Cut, EscPos } from "./builder";
export { describe } from "./describe";
export { dateTime, day } from "./layout/format";
export { tableCodeSlipJob } from "./layout/guest";
export { type KitchenTicket, kitchenTicket, kitchenTicketJob, testPageJob } from "./layout/kitchen";
export { type LabelData, labelJob } from "./layout/labels";
export { type LayoutOptions, receiptJob } from "./layout/receipt";
export {
  type ReportRow,
  type ShiftReportContext,
  shiftReportJob,
  shiftReportRows,
} from "./layout/shift-report";
export { defaultProfile, PROFILE_58MM, PROFILE_80MM, type PrinterProfile } from "./profile";
export { qrBitmap, qrModules } from "./qr";
export { displayWidth, toAscii, twoColumns, wrap } from "./text";

import { barcodeBitmap, moduleDotsFor, symbologyFor } from "../barcode";
import type { EscPos } from "../builder";
import type { PrinterProfile } from "../profile";

/**
 * A barcode the way this printer prints them (ADR 0042): the printer's own `GS k` or a raster
 * image, at the widest module that fits the paper. Returns false, printing nothing, when the code
 * can't be printed: Code 128 can't carry it, or it's too wide even at 2 dots a module. Centre the
 * line first: the image is the paper's width with the bars in its middle; native bars follow
 * the alignment.
 */
export function printBarcode(
  p: EscPos,
  code: string,
  profile: PrinterProfile,
  height: number,
): boolean {
  const symbology = symbologyFor(code);
  if (!symbology) return false;
  const moduleDots = moduleDotsFor(symbology, code, profile.dots);
  if (!moduleDots) return false;
  if (profile.barcode === "native") p.barcode(symbology, code, { moduleDots, height });
  else p.image(barcodeBitmap(symbology, code, profile.dots, moduleDots, height));
  return true;
}

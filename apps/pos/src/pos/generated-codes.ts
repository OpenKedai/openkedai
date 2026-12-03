import { deviceSegment, nextGeneratedCode } from "@openkedai/core";
import { outletCodes, type Product, type StaffMember, saveProduct } from "@openkedai/db";
import { NotAllowedError } from "./attendance";
import { currentDevice, type PosContext, scopeOf } from "./context";

/** Thrown on a device whose code isn't T1–T999: it has no segment to make codes from. */
export class NoSegmentError extends Error {
  readonly code = "noSegment";
  constructor(deviceCode: string) {
    super(`Device ${deviceCode} has no barcode segment; make codes in the back office`);
    this.name = "NoSegmentError";
  }
}

/**
 * The next code this device may give an item (ADR 0042: EAN-13 `04`, the device's segment, a
 * count); throws NotAllowedError for a cashier and a NoSegmentError (`code: "noSegment"`) on a
 * device without a T number up to 999. `alsoTaken` are codes already in the open form. Reads
 * every barcode row of the outlet, archived included. Nothing is saved: the code becomes the
 * item's when the form is saved, and saving refuses it if another item took it meanwhile.
 */
export async function nextCodeForDevice(
  ctx: PosContext,
  staff: Pick<StaffMember, "id" | "role">,
  alsoTaken: readonly string[] = [],
): Promise<string> {
  if (staff.role === "cashier") {
    throw new NotAllowedError("Only owners and managers make barcodes for items");
  }
  const device = await currentDevice(ctx);
  const segment = deviceSegment(device.code);
  if (segment === null) throw new NoSegmentError(device.code);
  return nextGeneratedCode(segment, [...(await outletCodes(ctx.db, scopeOf(ctx))), ...alsoTaken]);
}

/**
 * Labels' "Give them barcodes" (ADR 0042): a code from this device's segment for each item that
 * has none, saved on the item as the product form saves one (owners and managers; the same errors
 * as `nextCodeForDevice`). Returns how many items got a code.
 */
export async function giveBarcodes(
  ctx: PosContext,
  staff: Pick<StaffMember, "id" | "role">,
  products: readonly Product[],
): Promise<number> {
  const given: string[] = [];
  for (const product of products) {
    if (product.barcodes.length > 0) continue;
    const code = await nextCodeForDevice(ctx, staff, given);
    await saveProduct(ctx.db, scopeOf(ctx), { ...product, barcodes: [code] });
    given.push(code);
  }
  return given.length;
}

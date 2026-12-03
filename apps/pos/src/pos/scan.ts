import {
  type CodeProblem,
  type Order,
  parseReceiptCode,
  type ReceiptCode,
  type ScaleRule,
} from "@openkedai/core";
import type { ModifierGroup, Product } from "@openkedai/db";
import type { PosContext } from "./context";
import { addScannedProduct, type Opening, type ScanResult } from "./retail-orders";
import { addScaleLabel } from "./scale-orders";
import { type CodeLookup, lookupCode, type ProductIndex } from "./search";

/**
 * What a scanned code does on the register, whatever scanned it: the camera, a code typed into
 * the search and sent, or (Part 3) a keyboard scanner. Found: as `addScannedProduct`. Not found:
 * the screen says so, and owners and managers may add an item with that code. A scale label
 * (ADR 0039) adds its line, or says no item has its scale code, or that its item is sold by the
 * piece.
 */
export type ScanOutcome =
  | ScanResult
  /** A receipt's code (ADR 0042): the register opens it with `findReceiptByCode`. */
  | { kind: "receipt"; code: ReceiptCode }
  /** A parent with variants (ADR 0040): the register opens the choice of its variants. */
  | { kind: "chooseVariant"; product: Product }
  | { kind: "unknown"; code: string }
  | { kind: "invalid"; code: string; reason: CodeProblem }
  | { kind: "scaleUnknown"; code: string; itemCode: number }
  | { kind: "scaleMismatch"; code: string; product: Product };

export async function scanCode(
  ctx: PosContext,
  staffId: string,
  input: {
    index: ProductIndex;
    order: Order | null;
    code: string;
    opening: Opening;
    groups: readonly Pick<ModifierGroup, "id" | "minSelect">[];
    /** From a "3*" prefix or the Qty pad; one when absent. Refused for weighed items and labels. */
    quantity?: number;
    /** The outlet's scale label rules (ADR 0039); none reads no labels. */
    rules?: readonly ScaleRule[];
  },
): Promise<ScanOutcome> {
  const found = lookupScan(input.index, input.code, input.rules);
  switch (found.kind) {
    case "receipt":
    case "unknown":
    case "scaleUnknown":
      return found;
    case "invalid":
      return { ...found, code: input.code.trim() };
    case "scaleMismatch":
      return { kind: "scaleMismatch", code: found.label.code, product: found.product };
    case "scale": {
      const { product, label } = found;
      // Each label is its own weighing: a typed quantity is refused, not multiplied.
      if (input.quantity !== undefined) return { kind: "quantityRefused", product };
      const added = await addScaleLabel(ctx, staffId, input.order, product, label, input.opening);
      return { kind: "added", ...added };
    }
    default:
      // A parent's own code opens its variants; a variant's code adds the variant directly.
      if (input.index.variants.has(found.product.id)) {
        return { kind: "chooseVariant", product: found.product };
      }
      return addScannedProduct(
        ctx,
        staffId,
        input.order,
        found.product,
        input.opening,
        input.groups,
        input.quantity,
      );
  }
}

/**
 * What a scanned code names, adding nothing: a receipt's code first (ADR 0042: checked before
 * any product, everywhere a scan arrives), then `lookupCode` with the outlet's scale label
 * rules. The price check uses it.
 */
export function lookupScan(
  index: ProductIndex,
  code: string,
  rules: readonly ScaleRule[] = [],
): { kind: "receipt"; code: ReceiptCode } | CodeLookup {
  const receipt = parseReceiptCode(code);
  return receipt ? { kind: "receipt", code: receipt } : lookupCode(index, code, rules);
}

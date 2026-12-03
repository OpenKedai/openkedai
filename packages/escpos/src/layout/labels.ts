import { formatMoney, type Money } from "@openkedai/core";
import { wrap } from "../text";
import { printBarcode } from "./codes";
import { type LayoutOptions, start } from "./receipt";

/** One item's shelf label (ADR 0042). */
export type LabelData = {
  name: string;
  /** Shelf price for one unit (core's `shelfPrice`), in sen. */
  price: Money;
  /** "Incl. SST" when the price includes tax above zero. */
  taxIncluded: boolean;
  /** M15b room: printed as a price per unit, "RM12.90 / kg". */
  unit?: string;
  /** A stored, normalised barcode; none prints no bars. */
  code?: string;
  sku?: string;
  /** 1–99. */
  copies: number;
};

/** Most copies of one label. */
export const MAX_LABEL_COPIES = 99;

/**
 * Every copy of every label given, as one print job, on continuous receipt paper: the name in
 * bold double width, the price in double size, the tax line, the bars with the code's digits
 * under them, the SKU. Labels are parted by the cutter where the printer has one, else by a
 * dashed line.
 */
export function labelJob(
  labels: readonly LabelData[],
  { profile, t, currency }: LayoutOptions,
): Uint8Array {
  const width = profile.columns;
  const half = Math.floor(width / 2);
  const p = start(profile).align("center");
  for (const label of labels) {
    if (!Number.isInteger(label.copies) || label.copies < 1 || label.copies > MAX_LABEL_COPIES) {
      throw new RangeError(`Copies are 1 to ${MAX_LABEL_COPIES}`);
    }
    const price = formatMoney(label.price, currency);
    const priceText = label.unit ? t("label.perUnit", { price, unit: label.unit }) : price;
    for (let copy = 0; copy < label.copies; copy++) {
      p.bold(true).size(2, 1);
      for (const line of wrap(label.name, half)) p.line(line);
      p.size(2, 2);
      for (const line of wrap(priceText, half)) p.line(line);
      p.size(1, 1).bold(false);
      if (label.taxIncluded) p.line(t("label.taxIncluded"));
      if (label.code) {
        p.line("");
        // The digits print even without bars (too wide for the paper), for typing.
        printBarcode(p, label.code, profile, 80);
        p.line(label.code);
      }
      if (label.sku) p.line(label.sku);
      if (profile.cut !== "none") {
        p.feed(profile.feedBeforeCut).cut(profile.cut);
      } else {
        p.line("-".repeat(width)).feed(2);
      }
    }
  }
  return p.align("left").bytes();
}

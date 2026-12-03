import { sen, shelfPrice } from "@openkedai/core";
import {
  activeCodesByProduct,
  codesChangedAt,
  getLocalSetting,
  loadCatalog,
  type Product,
  setLocalSetting,
} from "@openkedai/db";
import { type LabelData, labelJob } from "@openkedai/escpos";
import type { PrinterConfig } from "@openkedai/printer";
import { currentOutlet, type PosContext, scopeOf } from "./context";
import { pricingFor, taxSnapshotFor } from "./orders";
import { devicePrinters, type Printing, receiptTranslator } from "./printing";
import { registerModeOf } from "./register-mode";
import { type Opening, RETAIL_OPENING } from "./retail-orders";

/** Shelf labels on a receipt printer (ADR 0042). */

export type LabelRequest = { productIds: readonly string[]; copies: number; printerId: string };

/** The local "labels printed at" time (ISO), moved on when a whole batch was queued. */
export const LABELS_PRINTED_AT = "labels.printed_at";

/** Most labels in one print job, so a jam reprints little. */
export const LABELS_PER_JOB = 10;

/** What each product's label prints, priced for `opening.channel`: its first code, its SKU. */
export async function labelData(
  ctx: PosContext,
  products: readonly Product[],
  copies: number,
  opening: Opening,
): Promise<LabelData[]> {
  const [outlet, codes] = await Promise.all([
    currentOutlet(ctx),
    activeCodesByProduct(ctx.db, scopeOf(ctx)),
  ]);
  const pricing = pricingFor(outlet, opening.channel);
  return products.map((product) => {
    const tax = taxSnapshotFor(ctx, outlet, product);
    const shelf = shelfPrice({
      price: sen(product.price),
      rateBasisPoints: tax.rateBasisPoints,
      pricing,
    });
    const code = codes.get(product.id)?.[0];
    return {
      name: product.name,
      price: shelf.price,
      taxIncluded: shelf.includesTax,
      // Sold by weight or length (ADR 0039): the price is per unit, "RM12.90 / kg".
      ...(product.unit && { unit: product.unit }),
      ...(code && { code }),
      ...(product.sku && { sku: product.sku }),
      copies,
    };
  });
}

/**
 * How labels are priced on this device: `retail` on a shop register, `takeaway` on a café's
 * (the plan's overrule list).
 */
export async function labelOpening(ctx: PosContext): Promise<Opening> {
  return (await registerModeOf(ctx)) === "retail" ? RETAIL_OPENING : { channel: "takeaway" };
}

/** The printers labels can go to: this device's enabled receipt printers. */
export async function labelPrinters(ctx: PosContext): Promise<PrinterConfig[]> {
  return (await devicePrinters(ctx)).filter(
    (printer) => printer.enabled && printer.roles.includes("receipt"),
  );
}

/** Splits labels into jobs of at most `LABELS_PER_JOB` copies, splitting a label's copies too. */
export function labelJobs(labels: readonly LabelData[]): LabelData[][] {
  const jobs: LabelData[][] = [];
  let job: LabelData[] = [];
  let count = 0;
  for (const label of labels) {
    let left = label.copies;
    while (left > 0) {
      const copies = Math.min(left, LABELS_PER_JOB - count);
      job.push({ ...label, copies });
      left -= copies;
      count += copies;
      if (count === LABELS_PER_JOB) {
        jobs.push(job);
        job = [];
        count = 0;
      }
    }
  }
  if (job.length > 0) jobs.push(job);
  return jobs;
}

/**
 * Queues jobs of at most 10 labels on the printer, priced as `labelOpening`, in the order the
 * products were given; returns how many jobs. Sets the local "labels printed at" time when
 * every job was queued. Printing is a local queue: nothing waits on a network.
 */
export async function printLabels(
  ctx: PosContext,
  { queue, t }: Printing,
  request: LabelRequest,
): Promise<number> {
  const printer = (await devicePrinters(ctx)).find((entry) => entry.id === request.printerId);
  if (!printer) throw new Error(`No printer ${request.printerId} on this device`);
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  const byId = new Map(catalog.products.map((product) => [product.id, product]));
  const products = request.productIds.flatMap((id) => byId.get(id) ?? []);
  const labels = await labelData(ctx, products, request.copies, await labelOpening(ctx));
  const outlet = await currentOutlet(ctx);
  const jobs = labelJobs(labels);
  for (const job of jobs) {
    const count = job.reduce((total, label) => total + label.copies, 0);
    const bytes = labelJob(job, {
      profile: printer.profile,
      t: receiptTranslator(outlet),
      currency: ctx.pack.currency,
    });
    await queue.enqueue(printer.id, "label", t("labels.job", { count }), bytes);
  }
  await setLocalSetting(ctx.db, LABELS_PRINTED_AT, ctx.now().toISOString());
  return jobs.length;
}

/**
 * Active products whose row or barcodes changed after the last label print on this device;
 * none printed yet (`since` null) means every active product.
 */
export async function productsChangedSinceLabels(
  ctx: PosContext,
): Promise<{ since: string | null; products: Product[] }> {
  const [since, catalog, codes] = await Promise.all([
    getLocalSetting(ctx.db, LABELS_PRINTED_AT),
    loadCatalog(ctx.db, scopeOf(ctx)),
    codesChangedAt(ctx.db, scopeOf(ctx)),
  ]);
  if (!since) return { since: null, products: catalog.products };
  const after = (time: string | undefined) =>
    time !== undefined && Date.parse(time) > Date.parse(since);
  return {
    since,
    products: catalog.products.filter(
      (product) => after(product.updatedAt) || after(codes.get(product.id)),
    ),
  };
}

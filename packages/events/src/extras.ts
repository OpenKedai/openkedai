import { type PosExtras, SALES_CHANNELS } from "@openkedai/core";
import { z } from "zod";

/**
 * Schemas for the POS items plugins contribute (ADR 0018): what a plugin
 * declares (`contributionsSchema`, defaults filled in) and the merged set the
 * hub serves to devices (`posExtrasSchema`, ids prefixed with their source).
 */

const label = z.string().trim().min(1).max(200);
const localizedText = z.union([
  label,
  z.strictObject({ en: label, ms: label.optional(), "zh-Hans": label.optional() }),
]);
const channels = z.array(z.enum(SALES_CHANNELS)).min(1).optional();
const tenderMethod = z.enum(["card", "qr", "ewallet", "other"]);
const reference = z.enum(["none", "optional", "required"]);
const fieldType = z.enum(["text", "number", "phone"]);
const blockText = z.union([
  z.string().min(1).max(500),
  z.strictObject({
    en: z.string().min(1).max(500),
    ms: z.string().min(1).max(500).optional(),
    "zh-Hans": z.string().min(1).max(500).optional(),
  }),
]);

function uniqueIds(items: readonly { id: string }[], context: z.RefinementCtx, path: string) {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.id)) {
      context.addIssue({
        code: "custom",
        message: `Duplicate id "${item.id}"`,
        path: [path, index],
      });
    }
    seen.add(item.id);
  });
}

function extrasSchema(id: z.ZodString) {
  return z
    .strictObject({
      tenders: z
        .array(
          z.strictObject({
            id,
            name: localizedText,
            method: tenderMethod,
            reference: reference.default("none"),
            last4: reference.default("none"),
            integrated: z.boolean().optional(),
          }),
        )
        .max(20)
        .default([]),
      receiptBlocks: z
        .array(
          z
            .strictObject({
              id,
              text: blockText.optional(),
              qr: z.string().min(1).max(300).optional(),
              channels,
            })
            .refine(
              (block) => block.text !== undefined || block.qr !== undefined,
              "A receipt block needs text or a QR code",
            ),
        )
        .max(10)
        .default([]),
      orderFields: z
        .array(
          z.strictObject({
            id,
            label: localizedText,
            type: fieldType,
            required: z.boolean().default(false),
            maxLength: z.number().int().min(1).max(200).default(60),
            channels,
            print: z
              .strictObject({
                receipt: z.boolean().default(false),
                kitchen: z.boolean().default(false),
              })
              .default({ receipt: false, kitchen: false }),
          }),
        )
        .max(10)
        .default([]),
    })
    .superRefine((extras, context) => {
      uniqueIds(extras.tenders, context, "tenders");
      uniqueIds(extras.receiptBlocks, context, "receiptBlocks");
      uniqueIds(extras.orderFields, context, "orderFields");
    });
}

/** What one plugin declares in `contributes`; ids are unique within the plugin. */
export const contributionsSchema = extrasSchema(
  z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "Expected lowercase letters, digits, - or _"),
);

/** The merged items a device uses; ids are `<source>:<id>`, e.g. `grab:grabpay`. */
export const posExtrasSchema = extrasSchema(
  z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}:[a-z0-9][a-z0-9_-]{0,39}$/, "Expected <source>:<id>"),
);

/** Merges each source's items into one set, prefixing ids with the source's id. */
export function mergeExtras(sources: readonly { source: string; extras: PosExtras }[]): PosExtras {
  const prefix = <T extends { id: string }>(source: string, items: readonly T[]) =>
    items.map((item) => ({ ...item, id: `${source}:${item.id}` }));
  return {
    tenders: sources.flatMap(({ source, extras }) => prefix(source, extras.tenders)),
    receiptBlocks: sources.flatMap(({ source, extras }) => prefix(source, extras.receiptBlocks)),
    orderFields: sources.flatMap(({ source, extras }) => prefix(source, extras.orderFields)),
  };
}

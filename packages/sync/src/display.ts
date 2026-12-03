import { LOCALES } from "@openkedai/i18n";
import { z } from "zod";
import { formatPairingCode } from "./pairing";

/**
 * The customer display's API (ADR 0041). The schema is the privacy boundary: a display state has
 * lines, the bill's totals and payment figures, and no field for staff, notes, order fields,
 * tables or other tills. The hub keeps the parsed value only, so fields a newer till adds are
 * dropped before anything stores or relays them. Money is integer sen throughout.
 */

const id = z.string().min(1).max(64);
const money = z.number().int().min(0).max(1e12);
const basisPoints = z.number().int().min(0).max(10_000);

/** One line as rung up: its name as ordered, never translated. */
export const displayLineSchema = z.object({
  id: z.string().max(40),
  name: z.string().max(100),
  /** Positive, and a decimal with a unit for weighed items (M15b room). */
  quantity: z.number().positive().max(100_000),
  unit: z.string().max(10).optional(),
  options: z.array(z.string().max(100)).max(20),
  /** The line's amount before discounts, as on the receipt. */
  amount: money,
  /** Its discount, with its share of a bill discount (as on the receipt); absent when none. */
  discount: money.optional(),
});
export type DisplayLine = z.infer<typeof displayLineSchema>;

export const displayOrderSchema = z.object({
  /** At most 300, the newest; `moreLines` counts those left out. */
  lines: z.array(displayLineSchema).max(300),
  moreLines: z.number().int().min(0).optional(),
  subtotal: money,
  discountTotal: money,
  serviceCharge: z.object({ rateBasisPoints: basisPoints, amount: money }),
  taxes: z
    .array(z.object({ code: z.string().max(10), rateBasisPoints: basisPoints, tax: money }))
    .max(10),
  pricesIncludeTax: z.boolean(),
  total: money,
});
export type DisplayOrder = z.infer<typeof displayOrderSchema>;

/** The shop's static DuitNow QR (fetched with `GET /api/display/qr`), or an exact-amount one. */
export const displayQrSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("static") }),
  z.object({ kind: z.literal("payment"), data: z.string().min(1).max(2000) }),
]);
export type DisplayQr = z.infer<typeof displayQrSchema>;

export const displayPaymentSchema = z.object({
  /** For cash, the rounded cash due. */
  due: money,
  method: z.enum(["cash", "card", "qr", "other"]).optional(),
  tendered: money.optional(),
  change: money.optional(),
  qr: displayQrSchema.optional(),
  /** A split bill's part: "Part 2 of 3". */
  part: z
    .object({ number: z.number().int().min(1).max(99), count: z.number().int().min(1).max(99) })
    .optional(),
});
export type DisplayPayment = z.infer<typeof displayPaymentSchema>;

export const displayPhases = ["idle", "order", "payment", "thanks"] as const;
export type DisplayPhase = (typeof displayPhases)[number];

/** What a till's display shows now. */
export const displayStateSchema = z.object({
  /** A new id each time the till's app starts; with `seq`, orders states from one till. */
  session: z.string().min(1).max(40),
  seq: z.number().int().min(0),
  phase: z.enum(displayPhases),
  order: displayOrderSchema.optional(),
  payment: displayPaymentSchema.optional(),
  thanks: z.object({ paid: money, change: money }).optional(),
});
export type DisplayState = z.infer<typeof displayStateSchema>;

/** `POST /api/display/state` (a till's device token; body at most 64 KB). */
export const displayStatePushSchema = z.strictObject({ state: displayStateSchema });
export type DisplayStatePush = z.infer<typeof displayStatePushSchema>;

/** How many displays follow the till now; 0 tells it to go quiet. */
export const displayStateReplySchema = z.object({ watching: z.number().int().min(0) });
export type DisplayStateReply = z.infer<typeof displayStateReplySchema>;

/** `GET /api/display` (a display token). */
export const displayFeedSchema = z.object({
  shopName: z.string(),
  /** The receipt language, and the receipt's second language (ADR 0021). */
  language: z.enum(LOCALES),
  secondLanguage: z.enum(LOCALES).nullable(),
  currency: z.object({ symbol: z.string(), minorUnits: z.number().int() }),
  /** The outlet has a static DuitNow QR; `qrVersion` changes when it does. */
  staticQr: z.boolean(),
  qrVersion: z.number().int(),
  /** Null: show the idle screen. */
  state: displayStateSchema.nullable(),
  /** Where the hub's source code is (AGPL section 13), for the idle screen's link. */
  sourceUrl: z.string().optional(),
  /** The hub's clock. */
  now: z.string(),
});
export type DisplayFeed = z.infer<typeof displayFeedSchema>;

/** `GET /api/display/qr`: the outlet's DuitNow QR image (a `data:` URL), or null. */
export const displayQrImageSchema = z.object({ image: z.string().nullable() });
export type DisplayQrImage = z.infer<typeof displayQrImageSchema>;

/**
 * A display pairing code, bound to one till. `link` is `<address>/display#code=XXXX-XXXX`: the
 * code is in the fragment, so it never reaches a server log.
 */
export const displayPairingCodeSchema = z.object({
  code: z.string(),
  expiresAt: z.string(),
  addresses: z.array(z.string()),
  link: z.string(),
});
export type DisplayPairingCode = z.infer<typeof displayPairingCodeSchema>;

/** `POST /api/admin/display/pairing`: the back office makes a code for a till. */
export const adminDisplayPairingRequestSchema = z.strictObject({ registerId: id });

/** `POST /api/display/pair`. */
export const displayPairRequestSchema = z.strictObject({
  code: z.string().min(1).max(20),
  name: z.string().trim().min(1).max(100),
});
export type DisplayPairRequest = z.infer<typeof displayPairRequestSchema>;

/** What a display keeps after pairing; `displayToken` is sent as `Authorization: Bearer`. */
export const displayCredentialsSchema = z.object({
  tenantId: id,
  outletId: id,
  deviceId: id,
  /** The till it follows. */
  registerId: id,
  displayToken: z.string().min(32).max(200),
});
export type DisplayCredentials = z.infer<typeof displayCredentialsSchema>;

/**
 * The page a display opens to pair, with the code in the fragment (never sent to a server):
 * `http://192.168.1.20:8080/display#code=ABCD-EFGH`, at the first address.
 */
export function displayPairingLink(code: string, addresses: readonly string[]): string {
  const base = (addresses[0] ?? "").replace(/\/+$/, "");
  return `${base}/display#code=${formatPairingCode(code)}`;
}

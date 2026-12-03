import type { CurrencyFormat, MeasureUnit, PricingMode } from "@openkedai/core";
import type { GuestCodes, GuestRequestLine, GuestRequestStatus } from "@openkedai/db";
import type { Locale } from "@openkedai/i18n";
import { z } from "zod";

/**
 * QR table ordering (ADR 0028): what a guest's phone and a POS exchange with the hub. Guests
 * never write events; they send ids and quantities, and the hub prices and holds the request.
 */

/** Caps on what one phone can send, checked by the hub; the page shows them too. */
export const GUEST_LIMITS = {
  /** Lines in one request. */
  lines: 20,
  /** Units of one line. */
  quantity: 20,
  /** Modifiers on one line. */
  modifiers: 20,
  /** Characters in a line's note, after control characters are removed. */
  note: 140,
  /** Requests a table can have waiting for staff at once. */
  waitingPerTable: 3,
  /** Bytes in a request body. */
  bodyBytes: 8192,
} as const;

const id = z.string().min(1).max(64);

export const guestOrderRequestSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        productId: id,
        modifierIds: z.array(id).max(GUEST_LIMITS.modifiers),
        quantity: z.number().int().min(1).max(GUEST_LIMITS.quantity),
        // Generous here: the note is cut to the limit after control characters go.
        note: z
          .string()
          .max(GUEST_LIMITS.note * 4)
          .optional(),
      }),
    )
    .min(1)
    .max(GUEST_LIMITS.lines),
});
export type GuestOrderRequest = z.infer<typeof guestOrderRequestSchema>;

/**
 * Whether the page can send: `open`; `paused` by the owner; `seatFirst` when staff must open
 * the table first (the shop's setting).
 */
export type GuestState = "open" | "paused" | "seatFirst";

export type GuestModifier = { id: string; name: string; price: number; per: "unit" | "line" };

/** `GET /guest/api/menu`: the menu as a guest sees it. No costs, staff, devices or other tables. */
export type GuestMenu = {
  shopName: string;
  tableName: string;
  /** The shop's receipt language: the page's default when the phone's isn't one of ours. */
  language: Locale;
  currency: CurrencyFormat;
  /** Whether prices include SST, and the dine-in service charge, to say so on the page. */
  pricing: PricingMode;
  serviceChargeBasisPoints: number;
  state: GuestState;
  showBill: boolean;
  limits: typeof GUEST_LIMITS;
  categories: { id: string; name: string }[];
  products: {
    id: string;
    name: string;
    price: number;
    categoryId: string | null;
    modifierGroupIds: string[];
  }[];
  modifierGroups: {
    id: string;
    name: string;
    minSelect: number;
    maxSelect: number;
    modifiers: GuestModifier[];
  }[];
};

/** A request as its own party sees it. */
export type GuestRequestView = {
  id: string;
  status: GuestRequestStatus;
  lines: GuestRequestLine[];
  total: number;
  createdAt: string;
};

/** `GET /guest/api/table`: the party's requests, and its running bill if the shop shows it. */
export type GuestTable = {
  state: GuestState;
  requests: GuestRequestView[];
  bill: {
    /** `unit`: sold by weight or length (ADR 0039), `quantity` in thousandths of it. */
    lines: {
      name: string;
      quantity: number;
      unit?: MeasureUnit;
      modifiers: string[];
      amount: number;
    }[];
    total: number;
  } | null;
};

/** A request as staff see it on the POS. */
export type StaffGuestRequest = GuestRequestView & {
  tableId: string;
  tableName: string;
  partyId: string;
  auto: boolean;
  orderId: string | null;
  lineIds: string[] | null;
};

/** `GET /api/guest`: a POS's view of QR ordering. */
export type GuestStatus = {
  /** Switched on in the back office and the hub has an `https://` public address. */
  available: boolean;
  enabled: boolean;
  paused: boolean;
  autoAccept: boolean;
  codes: GuestCodes;
  /** Requests waiting for staff, oldest first. */
  waiting: StaffGuestRequest[];
  /** Requests accepted automatically in the last half hour, for devices that print them. */
  autoAccepted: StaffGuestRequest[];
};

export const guestDecisionSchema = z.strictObject({ staffId: id });
export const guestPauseSchema = z.strictObject({ paused: z.boolean() });
export const sittingCodeRequestSchema = z.strictObject({
  tableId: id,
  staffId: id,
  /** The table has an open order, and staff say these are new guests: they start apart from it. */
  newGuests: z.boolean().optional(),
});

/** `POST /api/guest/requests/:id/accept`: the order events the hub wrote, to store at once. */
export type GuestAcceptResult = {
  request: StaffGuestRequest;
  orderId: string;
  events: unknown[];
};

/** `POST /api/guest/sittings`: a code for one party at one table, to print on a slip. */
export type SittingCode = {
  url: string;
  tableName: string;
  partyId: string;
  /** Orders from this party go to the kitchen without staff confirming (the slip says so). */
  autoAccept?: boolean;
};

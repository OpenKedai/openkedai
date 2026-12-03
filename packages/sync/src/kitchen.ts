import type { SalesChannel, StationTicket } from "@openkedai/core";
import type { Locale } from "@openkedai/i18n";

/** A kitchen display station as a screen needs it (ADR 0026). */
export type KitchenStationInfo = {
  id: string;
  name: string;
  /** Empty: every item. */
  categoryIds: string[];
  warnMinutes: number;
  lateMinutes: number;
};

/** A ticket with the names a screen shows: who sent it, and where moved items came from. */
export type KitchenTicket = StationTicket & {
  sentByName: string;
  movedFromPlace?: { channel: SalesChannel; tableNumber?: string };
};

/**
 * `GET /api/kitchen?station=<id>` (ADR 0026): a station's tickets, for a paired kitchen
 * display. `station` is null until the screen picks one of `stations`.
 */
export type KitchenFeed = {
  shopName: string;
  /** The outlet's kitchen language (or its receipt language), the screen's default. */
  language: Locale;
  stations: KitchenStationInfo[];
  station: KitchenStationInfo | null;
  /** Tickets still to cook, oldest first. */
  tickets: KitchenTicket[];
  /** Tickets finished in the last hours, most recently bumped first, to recall. */
  done: KitchenTicket[];
  /** The hub's clock, so a screen with a wrong clock still shows the right ages. */
  now: string;
};

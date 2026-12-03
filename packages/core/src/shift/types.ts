import type { ShiftCashMovement } from "../events";
import type { Money } from "../money";
import type { Stamp } from "../order";

/** Cash paid into or out of the drawer during a shift (not a sale or refund). */
export type ShiftMovement = Omit<ShiftCashMovement, "shiftId"> & Stamp & { eventId: string };

/** An event the reducer could not apply, kept for audit. */
export type ShiftConflict = { eventId: string; reason: string };

/** One device's cash drawer session: a projection of its shift events. */
export type Shift = {
  id: string;
  tenantId: string;
  outletId: string;
  deviceId: string;
  /** 1, 2, 3… per device: the Z-report number. */
  number: number;
  status: "open" | "closed";
  openingFloat: Money;
  opened: Stamp;
  movements: ShiftMovement[];
  closed?: Stamp & { countedCash: Money };
  conflicts: ShiftConflict[];
  /** Ids of every event applied, so applying one twice changes nothing. */
  eventIds: string[];
};

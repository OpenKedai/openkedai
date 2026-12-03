import type { SalesChannel } from "../country";
import type { BasisPoints } from "../money";

export type ServiceChargeSettings = {
  rateBasisPoints: BasisPoints;
  /** Channels the outlet charges service on, e.g. dine-in only. */
  channels: readonly SalesChannel[];
};

/** The service charge rate for an order on `channel`: 0 where it does not apply. */
export function serviceChargeRateFor(
  channel: SalesChannel,
  settings: ServiceChargeSettings,
): BasisPoints {
  return settings.channels.includes(channel) ? settings.rateBasisPoints : 0;
}

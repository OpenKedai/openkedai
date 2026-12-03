import type { DisplayPairingCode } from "@openkedai/sync";
import {
  type ClientFactory,
  defaultClient,
  explain,
  type HubConnection,
  type ShopDevice,
} from "./hub";

/**
 * Settings → Customer display (ADR 0041): a code a display pairs with to follow this till, and
 * the displays that follow it. Owners and managers; the hub must list `customer-display`.
 */

/**
 * A pairing code bound to this till, with the link its QR code shows. The link uses the address
 * this till reaches the hub at (known to work on the shop's network), as device pairing does,
 * not the hub's first own address, which may be another network's.
 */
export async function createDisplayPairing(
  connection: HubConnection,
  makeClient: ClientFactory = defaultClient,
): Promise<DisplayPairingCode> {
  try {
    const pairing = await makeClient(connection.url, connection.token).createDisplayPairingCode();
    const base = connection.url.replace(/\/+$/, "");
    const addresses = [base, ...pairing.addresses.filter((address) => address !== base)];
    return { ...pairing, addresses, link: `${base}/display#code=${pairing.code}` };
  } catch (error) {
    throw explain(error);
  }
}

/** The displays following till `deviceId` (not removed), from the shop's device list. */
export function tillDisplays(devices: readonly ShopDevice[], deviceId: string): ShopDevice[] {
  return devices.filter(
    (device) => device.kind === "display" && device.registerId === deviceId && !device.removedAt,
  );
}

/** Where a display opens the pairing page: the link without its code. */
export function displayAddress(pairing: Pick<DisplayPairingCode, "link">): string {
  return pairing.link.split("#")[0] ?? pairing.link;
}

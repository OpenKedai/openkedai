import { type CountryPack, type Order, type OrderEvent, replayOrder } from "@openkedai/core";
import type { Accounts } from "../backoffice/accounts";
import type { Config } from "../config";
import type { LiveHub } from "../hub/live";
import type { HubRegistry } from "../hub/registry";
import type { PluginKernel } from "../plugins";
import type { Tenant, TenantSpace } from "../tenants";
import type { GuestLimiters } from "./limits";
import type { GuestTokens } from "./tokens";

export type GuestOptions = {
  config: Pick<Config, "publicUrls" | "dataDir">;
  registry: HubRegistry;
  accounts: Accounts;
  tenants: TenantSpace;
  kernel: PluginKernel;
  live: LiveHub;
  pack: CountryPack;
  now?: () => Date;
  /** Milliseconds, for the limiters; tests move it on. */
  clock?: () => number;
};

/** Everything QR ordering's routes share (ADR 0028). */
export type Guest = Omit<GuestOptions, "now"> & {
  now: () => Date;
  tokens: GuestTokens;
  limits: GuestLimiters;
  /** Runs `work` after the shop's earlier guest work, so two phones can't race. */
  serially: <T>(tenantId: string, work: () => Promise<T>) => Promise<T>;
};

/** The id of the device a shop's QR orders are written by on the hub, and its code. */
export const GUEST_DEVICE_ID = "qr-ordering";
export const GUEST_DEVICE_CODE = "QR";

/** The hub's `https://` public address, which QR ordering needs (ADR 0028), if it has one. */
export function guestBaseUrl(publicUrls: readonly string[]): string | undefined {
  return publicUrls.find((url) => url.startsWith("https://"));
}

/** The address a guest code opens. The code is in the fragment: never sent, logged or referred. */
export function guestPageUrl(base: string, token: string): string {
  return `${base}/guest/#${token}`;
}

export function serialQueue(): Guest["serially"] {
  const tails = new Map<string, Promise<unknown>>();
  return (tenantId, work) => {
    const run = (tails.get(tenantId) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    tails.set(tenantId, tail);
    void tail.then(() => {
      if (tails.get(tenantId) === tail) tails.delete(tenantId);
    });
    return run;
  };
}

export async function loadOrder(tenant: Tenant, orderId: string): Promise<Order | undefined> {
  return replayOrder((await tenant.events.forOrder(orderId)) as OrderEvent[]) ?? undefined;
}

/** The shop's open orders, oldest first. */
export async function openOrders(tenant: Tenant): Promise<Order[]> {
  const orders = await Promise.all(
    (await tenant.events.openOrderIds()).map((id) => loadOrder(tenant, id)),
  );
  return orders.filter((order): order is Order => order !== undefined);
}

export const scopeOf = (tenant: Tenant) => ({ tenantId: tenant.id, outletId: tenant.outletId });

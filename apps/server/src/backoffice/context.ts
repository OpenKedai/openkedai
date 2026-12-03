import type { CountryPack } from "@openkedai/core";
import type { Config } from "../config";
import { AttemptLimiter } from "../http-kit";
import type { HubRegistry, LiveHub } from "../hub";
import type { PluginKernel } from "../plugins";
import type { TenantSpace } from "../tenants";
import type { Accounts } from "./accounts";

/** Everything the back office's routes need. */
export type Office = {
  config: Pick<Config, "hubName" | "setupCode" | "publicUrls" | "port">;
  registry: HubRegistry;
  accounts: Accounts;
  tenants: TenantSpace;
  kernel: PluginKernel;
  live: LiveHub;
  pack: CountryPack;
  now: () => Date;
  /** Wrong passwords, setup codes and sign-in codes, per address and per email. */
  attempts: AttemptLimiter;
};

export function newAttemptLimiter(): AttemptLimiter {
  return new AttemptLimiter(10, 10 * 60_000);
}

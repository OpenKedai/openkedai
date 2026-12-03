import { getOutletWithProfile } from "@openkedai/db";
import type { PluginDefinition } from "@openkedai/plugin-sdk";
import { ordersIn } from "../backoffice/reports";
import type { Config } from "../config";
import type { TenantSpace } from "../tenants";
import { myInvoisPlugin } from "./plugin";

export { myInvoisPlugin } from "./plugin";

/**
 * The MyInvois plugin as the server runs it (ADR 0029), reading each shop's outlet and orders
 * from the hub's own data; none unless `OPENKEDAI_MYINVOIS` is off.
 */
export function builtInMyInvoisPlugin(
  config: Pick<Config, "myInvois">,
  tenants: TenantSpace,
): PluginDefinition[] {
  if (!config.myInvois.enabled) return [];
  const tenantOf = async (id: string) => {
    const tenant = await tenants.get(id);
    if (!tenant) throw new Error(`No shop ${id}`);
    return tenant;
  };
  return [
    myInvoisPlugin({
      environment: config.myInvois.environment,
      ...(config.myInvois.apiUrl && { apiUrl: config.myInvois.apiUrl }),
      shopOf: (tenantId) => ({
        outlet: async () => {
          const tenant = await tenantOf(tenantId);
          return getOutletWithProfile(tenant.db, tenant.outletId);
        },
        orders: async (period) => ordersIn(await tenantOf(tenantId), period),
      }),
    }),
  ];
}

import type { FastifyInstance } from "fastify";
import type { Config } from "../config";
import type { PluginKernel } from "../plugins";
import type { TenantSpace } from "../tenants";
import { registerDeviceRoutes } from "./devices";
import { registerDisplayRoutes } from "./display";
import { registerHubHttp } from "./http";
import { registerKitchenFeed } from "./kitchen";
import { LiveHub } from "./live";
import { advertise } from "./mdns";
import { registerPayments } from "./payments";
import type { HubRegistry } from "./registry";
import { registerHubRoutes } from "./routes";
import { bumpRevision } from "./shops";

export { deviceOf, hubGuard, requireDevice } from "./auth";
export { listDevices, removeDevice, renameDevice } from "./devices";
export { displayPairingCode, isTill } from "./display";
export type { LiveHub } from "./live";
export { hubTxt, lanAddresses } from "./mdns";
export { HubRegistry } from "./registry";
export { bumpRevision, catalogRevision } from "./shops";

export type HubOptions = {
  config: Pick<Config, "hubName" | "setupCode" | "publicUrls" | "port" | "mdns" | "sourceUrl">;
  registry: HubRegistry;
  tenants: TenantSpace;
  kernel: PluginKernel;
  serverVersion: string;
  now?: () => Date;
  /** How long to wait for a payment provider (ADR 0027); for tests. */
  paymentTimeoutMs?: number;
};

/**
 * The hub (ADR 0019): claiming, pairing, event and catalog sync, the live
 * WebSocket and mDNS, the kitchen display's feed, the customer display (ADR 0041) and integrated
 * payments. Call before `app.listen()`.
 */
export async function setUpHub(app: FastifyInstance, options: HubOptions): Promise<LiveHub> {
  const { config, registry } = options;
  const live = new LiveHub();
  registerHubHttp(app);
  await live.register(app, registry);
  registerHubRoutes(app, { ...options, live });
  registerDeviceRoutes(app, { ...options, live, now: options.now ?? (() => new Date()) });
  registerKitchenFeed(app, options);
  registerDisplayRoutes(app, { ...options, live });
  registerPayments(app, {
    ...options,
    ...(options.paymentTimeoutMs !== undefined && { providerTimeoutMs: options.paymentTimeoutMs }),
  });
  // A plugin's payment types and POS items may follow its settings (a Stripe key entered in the
  // back office): a new catalog revision makes devices fetch them again.
  options.kernel.onSettingsSaved((tenantId) => {
    void options.tenants
      .get(tenantId)
      .then((tenant) => tenant && bumpRevision(tenant, live))
      .catch((error: unknown) =>
        app.log.warn({ error: String(error) }, "Couldn't tell devices about plugin settings"),
      );
  });

  // The hub owner's code for adding a shop; printed on every start for whoever runs the server.
  const code = registry.setupCode(config.setupCode);
  const shops = registry.tenantIds().length;
  app.log.info(
    { setupCode: code, shops },
    `To add a shop to this hub, open it in a browser and choose Set up a new shop, or on the shop's POS app go to Settings → Hub → Move this shop to a hub. Setup code: ${code}`,
  );

  let stopAdvertising: (() => Promise<void>) | undefined;
  if (config.mdns) {
    app.addHook("onListen", async () => {
      // The port actually listened on (the configured one, unless it was 0).
      const address = app.server.address();
      const port = typeof address === "object" && address ? address.port : config.port;
      stopAdvertising = advertise(
        { name: config.hubName, port, hubId: registry.hubId() },
        (error) =>
          app.log.warn(
            { error: String(error) },
            "mDNS advertising failed, so devices won't find this hub on the network by themselves: pair them with the QR code or type the address. OPENKEDAI_MDNS=off turns advertising off",
          ),
      );
    });
  }
  app.addHook("preClose", async () => {
    live.closeAll();
    await stopAdvertising?.();
  });
  return live;
}

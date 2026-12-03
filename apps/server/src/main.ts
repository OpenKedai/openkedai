import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { malaysia } from "@openkedai/country-my";
import packageJson from "../package.json" with { type: "json" };
import { buildApp } from "./app";
import { Accounts, newAttemptLimiter, setUpBackOffice, signedIn } from "./backoffice";
import { type Backups, backupBeforeMigrating, startBackups } from "./backup";
import { isCommand, runCommand } from "./backup/commands";
import { loadConfig } from "./config";
import { setUpGuest } from "./guest";
import { HubRegistry, hubGuard, setUpHub } from "./hub";
import { builtInMyInvoisPlugin } from "./myinvois";
import { builtInPaymentPlugins } from "./payments";
import { setUpPlugins } from "./plugins";
import { registerSecurityHeaders } from "./security-headers";
import { createFileTenantSpace } from "./tenants";

// `keygen` and `restore` (ADR 0031) run and exit instead of serving.
if (isCommand(process.argv[2])) process.exit(await runCommand(process.argv.slice(2)));

const config = loadConfig();
// Fastify logs structured JSON to stdout.
const hops = config.trustProxy;
const app = buildApp({
  logger: { level: config.logLevel },
  // A number of proxies in front: believe that many hops of `X-Forwarded-For` (ADR 0028).
  trustProxy: typeof hops === "number" ? (_address, hop) => hop < hops : hops,
});
registerSecurityHeaders(app, { enabled: config.securityHeaders });
mkdirSync(config.dataDir, { recursive: true });
const registry = new HubRegistry(join(config.dataDir, "hub.sqlite"));
const tenants = createFileTenantSpace(config.dataDir, {
  beforeMigrating: backupBeforeMigrating(config.dataDir, {
    recipients: config.backup.recipients,
    serverVersion: packageJson.version,
  }),
});
const accounts = new Accounts(registry.sqlite);
const now = () => new Date();
let backups: Backups | undefined;
app.addHook("onClose", async () => {
  backups?.stop();
  await tenants.close();
  registry.close();
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, "shutting down");
    app.close().then(
      () => process.exit(0),
      (error: unknown) => {
        app.log.error(error, "error during shutdown");
        process.exit(1);
      },
    );
  });
}

try {
  const kernel = await setUpPlugins(app, {
    config,
    tenants,
    env: process.env,
    builtIn: [...builtInPaymentPlugins(config), ...builtInMyInvoisPlugin(config, tenants)],
    guard: hubGuard(registry, async (request) => {
      const who = await signedIn(request, { accounts, tenants, now });
      return who && { tenantId: who.tenant.id };
    }),
  });
  const live = await setUpHub(app, {
    config,
    registry,
    tenants,
    kernel,
    serverVersion: packageJson.version,
  });
  setUpBackOffice(
    app,
    {
      config,
      registry,
      accounts,
      tenants,
      kernel,
      live,
      pack: malaysia,
      now,
      attempts: newAttemptLimiter(),
    },
    { webDir: config.webDir },
  );
  setUpGuest(app, { config, registry, accounts, tenants, kernel, live, pack: malaysia, now });
  await app.listen({ host: config.host, port: config.port });
  backups = startBackups({
    dataDir: config.dataDir,
    config: config.backup,
    serverVersion: packageJson.version,
    log: app.log,
  });
  app.log.info(
    {
      everyHours: config.backup.intervalHours,
      keep: config.backup.keep,
      encrypted: config.backup.recipients.length > 0,
      s3: config.backup.s3 ? config.backup.s3.url : "off",
    },
    "backups",
  );
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

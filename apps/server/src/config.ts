import { hostname } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRecipient } from "./backup/age";
import { regionFromUrl, type S3Target } from "./backup/s3";

/**
 * Server settings. Every setting comes from an environment variable with a safe
 * default, so the server starts with zero configuration.
 */
export type Config = {
  /** Interface to listen on. `OPENKEDAI_HOST`, default `0.0.0.0`. */
  host: string;
  /** Port for the API, WebSocket and back office. `PORT`, default `8080`. */
  port: number;
  /** Log level. `OPENKEDAI_LOG_LEVEL`, default `info`. */
  logLevel: string;
  /** The one data folder: tenants, plugins, backups. `OPENKEDAI_DATA_DIR`, default `./data`. */
  dataDir: string;
  /** Plugins to load from a folder. `OPENKEDAI_PLUGINS_DIR`, default `<data dir>/plugins`. */
  pluginsDir: string;
  /** Installed plugin packages or paths, comma-separated. `OPENKEDAI_PLUGINS`, default none. */
  plugins: string[];
  /** Plugin ids not to start, comma-separated. `OPENKEDAI_PLUGINS_DISABLED`, default none. */
  pluginsDisabled: string[];
  /** Name devices show for this hub. `OPENKEDAI_HUB_NAME`, default the machine's host name. */
  hubName: string;
  /**
   * The hub owner's code for adding a shop to the hub. `OPENKEDAI_SETUP_CODE`, default one
   * made on first start, kept in the data folder and printed in the log on every start.
   */
  setupCode: string | undefined;
  /** Advertise the hub on the LAN over mDNS. `OPENKEDAI_MDNS` (`on`/`off`), default on. */
  mdns: boolean;
  /**
   * Addresses devices should use, comma-separated, e.g. `https://pos.example.my`.
   * `OPENKEDAI_PUBLIC_URL`, default every LAN address of this machine on `PORT`.
   */
  publicUrls: string[];
  /**
   * Where this hub's source code is, shown as a link on the back office, kitchen display and
   * guest pages (AGPL section 13, ADR 0037). Anyone running a modified hub sets it to their own
   * source. `OPENKEDAI_SOURCE_URL`, default the public OpenKedai repository.
   */
  sourceUrl: string;
  /**
   * Send security headers (Content-Security-Policy, frame and referrer rules) with the hub's
   * pages and API answers. `OPENKEDAI_SECURITY_HEADERS` (`on`/`off`), default on; turn it off
   * only when a proxy in front sets its own. The guest page's policy is always sent.
   */
  securityHeaders: boolean;
  /**
   * The built back office (`apps/web/dist`). `OPENKEDAI_WEB_DIR`, default the
   * `apps/web/dist` folder next to the server.
   */
  webDir: string;
  /**
   * Which proxies to believe about the client's address (`X-Forwarded-For`), so limits count
   * each customer rather than the proxy (ADR 0028). `OPENKEDAI_TRUST_PROXY`: `off`, `on` (any),
   * a number of proxy hops, or proxy addresses and CIDR ranges, comma-separated. Default off,
   * and one hop on Render, Railway and Fly, where every request comes through their proxy.
   */
  trustProxy: boolean | number | string[];
  /**
   * Where the built-in payment plugins send their requests, to try them against an
   * emulator (`scripts/payment-emulator.ts`). `OPENKEDAI_STRIPE_API_URL` and
   * `OPENKEDAI_HITPAY_API_URL`, default the providers' own APIs.
   */
  paymentApis: { stripe?: string; hitpay?: string };
  /**
   * MyInvois e-invoicing (ADR 0029). `OPENKEDAI_MYINVOIS`: `off` leaves the plugin out for every
   * shop (default on; each shop still turns it on with its own keys). `OPENKEDAI_MYINVOIS_ENV`:
   * `production` (default) or `sandbox`. `OPENKEDAI_MYINVOIS_API_URL`: another API, to try it
   * against `scripts/myinvois-emulator.ts`.
   */
  myInvois: { enabled: boolean; environment: "production" | "sandbox"; apiUrl?: string };
  backup: BackupConfig;
};

export type BackupConfig = {
  /**
   * Hours between snapshots of every database into `<data>/backups`.
   * `OPENKEDAI_BACKUP_INTERVAL_HOURS`, default 24; 0 turns scheduled snapshots off.
   */
  intervalHours: number;
  /** Snapshots to keep in `<data>/backups`. `OPENKEDAI_BACKUP_KEEP`, default 7. */
  keep: number;
  /**
   * age public keys (`age1…`) to encrypt snapshots and pre-migration copies to (ADR 0031).
   * `OPENKEDAI_BACKUP_AGE_RECIPIENT`, comma-separated; default none (gzip only, on the hub's own
   * disk). Required with S3. The hub never holds the private key.
   */
  recipients: string[];
  /**
   * Also upload each snapshot to an S3-compatible bucket: off unless `OPENKEDAI_BACKUP_S3_URL`
   * (the bucket's URL) and `OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID` / `…_SECRET_ACCESS_KEY` are set,
   * with a recipient. `OPENKEDAI_BACKUP_S3_REGION` defaults from the URL,
   * `OPENKEDAI_BACKUP_S3_PREFIX` to `openkedai/`.
   */
  s3: S3Target | undefined;
};

/** `apps/web/dist`, from `apps/server/src` (development) or `apps/server/dist` (the bundle). */
const DEFAULT_WEB_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url));

/** The address a hosting platform gives the app, so devices and pairing codes use it. */
function platformUrl(env: NodeJS.ProcessEnv): string | undefined {
  if (env.RENDER_EXTERNAL_URL) return env.RENDER_EXTERNAL_URL;
  if (env.RAILWAY_PUBLIC_DOMAIN) return `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
  if (env.FLY_APP_NAME) return `https://${env.FLY_APP_NAME}.fly.dev`;
  return undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = env.OPENKEDAI_DATA_DIR || "./data";
  const platform = platformUrl(env);
  return {
    host: env.OPENKEDAI_HOST || "0.0.0.0",
    port: parsePort(env.PORT, 8080),
    logLevel: env.OPENKEDAI_LOG_LEVEL || "info",
    dataDir,
    pluginsDir: env.OPENKEDAI_PLUGINS_DIR || join(dataDir, "plugins"),
    plugins: list(env.OPENKEDAI_PLUGINS),
    pluginsDisabled: list(env.OPENKEDAI_PLUGINS_DISABLED),
    hubName: env.OPENKEDAI_HUB_NAME || hostname(),
    setupCode: env.OPENKEDAI_SETUP_CODE || undefined,
    // On a hosting platform there is no shop network to announce the hub on.
    mdns: !OFF.includes((env.OPENKEDAI_MDNS ?? (platform ? "off" : "on")).toLowerCase()),
    publicUrls: (env.OPENKEDAI_PUBLIC_URL
      ? list(env.OPENKEDAI_PUBLIC_URL)
      : platform
        ? [platform]
        : []
    ).map((url) => url.replace(/\/+$/, "")),
    sourceUrl: sourceUrl(env.OPENKEDAI_SOURCE_URL),
    securityHeaders: !OFF.includes((env.OPENKEDAI_SECURITY_HEADERS ?? "on").toLowerCase()),
    webDir: env.OPENKEDAI_WEB_DIR || DEFAULT_WEB_DIR,
    trustProxy: parseTrustProxy(env.OPENKEDAI_TRUST_PROXY, platform ? 1 : false),
    paymentApis: {
      ...(env.OPENKEDAI_STRIPE_API_URL && { stripe: env.OPENKEDAI_STRIPE_API_URL }),
      ...(env.OPENKEDAI_HITPAY_API_URL && { hitpay: env.OPENKEDAI_HITPAY_API_URL }),
    },
    myInvois: {
      enabled: !OFF.includes((env.OPENKEDAI_MYINVOIS ?? "on").toLowerCase()),
      environment: myInvoisEnvironment(env.OPENKEDAI_MYINVOIS_ENV),
      ...(env.OPENKEDAI_MYINVOIS_API_URL && { apiUrl: env.OPENKEDAI_MYINVOIS_API_URL }),
    },
    backup: backupConfig(env),
  };
}

function backupConfig(env: NodeJS.ProcessEnv): BackupConfig {
  const recipients = list(env.OPENKEDAI_BACKUP_AGE_RECIPIENT);
  for (const recipient of recipients) {
    try {
      parseRecipient(recipient);
    } catch (error) {
      throw new Error(`Invalid OPENKEDAI_BACKUP_AGE_RECIPIENT: ${(error as Error).message}`);
    }
  }
  const s3 = s3Target(env);
  if (s3 && recipients.length === 0) {
    throw new Error(
      "OPENKEDAI_BACKUP_S3_URL is set: also set OPENKEDAI_BACKUP_AGE_RECIPIENT, the age public key (age1…) backups are encrypted to before they leave the hub. Make one with `node apps/server/dist/main.js keygen` or age-keygen (docs/self-hosting/backups.md)",
    );
  }
  return {
    intervalHours: parseNumber("OPENKEDAI_BACKUP_INTERVAL_HOURS", env, 24, 0),
    keep: parseNumber("OPENKEDAI_BACKUP_KEEP", env, 7, 1),
    recipients,
    s3,
  };
}

const OFF = ["off", "false", "0", "no"];

function myInvoisEnvironment(value: string | undefined): "production" | "sandbox" {
  const environment = (value || "production").toLowerCase();
  if (environment === "production" || environment === "sandbox") return environment;
  throw new Error(`Invalid OPENKEDAI_MYINVOIS_ENV "${value}": expected production or sandbox`);
}

function s3Target(env: NodeJS.ProcessEnv): S3Target | undefined {
  const url = env.OPENKEDAI_BACKUP_S3_URL;
  if (!url) return undefined;
  const accessKeyId = env.OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      "OPENKEDAI_BACKUP_S3_URL is set: also set OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID and OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY",
    );
  }
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw new Error(`Invalid OPENKEDAI_BACKUP_S3_URL "${url}": expected the bucket's http(s) URL`);
  }
  const prefix = env.OPENKEDAI_BACKUP_S3_PREFIX ?? "openkedai/";
  return {
    url: url.replace(/\/+$/, ""),
    region: env.OPENKEDAI_BACKUP_S3_REGION || regionFromUrl(url),
    accessKeyId,
    secretAccessKey,
    prefix: prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix,
  };
}

export const DEFAULT_SOURCE_URL = "https://github.com/OpenKedai/openkedai";

function sourceUrl(value: string | undefined): string {
  if (!value) return DEFAULT_SOURCE_URL;
  if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
    throw new Error(`Invalid OPENKEDAI_SOURCE_URL "${value}": expected an http(s) URL`);
  }
  return value;
}

function parseNumber(name: string, env: NodeJS.ProcessEnv, fallback: number, min: number): number {
  const value = env[name];
  if (!value) return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min) {
    throw new Error(`Invalid ${name} "${value}": expected a number of at least ${min}`);
  }
  return number;
}

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseTrustProxy(
  value: string | undefined,
  fallback: boolean | number,
): boolean | number | string[] {
  const text = value?.trim().toLowerCase();
  if (!text) return fallback;
  if (OFF.includes(text)) return false;
  if (["on", "true", "yes"].includes(text)) return true;
  if (/^\d+$/.test(text)) return Number(text);
  const addresses = list(text);
  if (addresses.some((address) => !/^[0-9a-f.:/]+$/.test(address))) {
    throw new Error(
      `Invalid OPENKEDAI_TRUST_PROXY "${value}": expected off, on, a number of hops, or addresses`,
    );
  }
  return addresses;
}

function parsePort(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const port = Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${value}": expected an integer from 1 to 65535`);
  }
  return port;
}

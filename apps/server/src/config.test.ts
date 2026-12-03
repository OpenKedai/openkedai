import { hostname } from "node:os";
import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";

// A public test key pair from the C2SP CCTV age vectors, and another public key.
const IDENTITY = "AGE-SECRET-KEY-1EGTZVFFV20835NWYV6270LXYVK2VKNX2MMDKWYKLMGR48UAWX40Q2P2LM0";
const RECIPIENT = "age1xmwwc06ly3ee5rytxm9mflaz2u56jjj36s0mypdrwsvlul66mv4q47ryef";
const OTHER_RECIPIENT = "age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p";

describe("loadConfig", () => {
  it("defaults every setting", () => {
    expect(loadConfig({})).toEqual({
      host: "0.0.0.0",
      port: 8080,
      logLevel: "info",
      dataDir: "./data",
      pluginsDir: "data/plugins",
      plugins: [],
      pluginsDisabled: [],
      hubName: hostname(),
      setupCode: undefined,
      mdns: true,
      publicUrls: [],
      sourceUrl: "https://github.com/OpenKedai/openkedai",
      securityHeaders: true,
      webDir: expect.stringMatching(/apps[/\\]web[/\\]dist$/),
      trustProxy: false,
      paymentApis: {},
      myInvois: { enabled: true, environment: "production" },
      backup: { intervalHours: 24, keep: 7, recipients: [], s3: undefined },
    });
  });

  it("reads settings from the environment", () => {
    const config = loadConfig({
      PORT: "3000",
      OPENKEDAI_HOST: "127.0.0.1",
      OPENKEDAI_DATA_DIR: "/data",
      OPENKEDAI_PLUGINS: " acme-loyalty, /opt/plugins/x.js ,",
      OPENKEDAI_PLUGINS_DISABLED: "noisy",
    });
    expect(config).toMatchObject({
      host: "127.0.0.1",
      port: 3000,
      dataDir: "/data",
      pluginsDir: "/data/plugins",
      plugins: ["acme-loyalty", "/opt/plugins/x.js"],
      pluginsDisabled: ["noisy"],
    });
    expect(loadConfig({ OPENKEDAI_PLUGINS_DIR: "/srv/p" }).pluginsDir).toBe("/srv/p");
    expect(
      loadConfig({
        OPENKEDAI_HUB_NAME: "Kedai hub",
        OPENKEDAI_SETUP_CODE: "K7QM-2XPA",
        OPENKEDAI_MDNS: "off",
        OPENKEDAI_PUBLIC_URL: "https://pos.example.my/, http://10.0.0.2:8080",
        OPENKEDAI_WEB_DIR: "/srv/web",
        OPENKEDAI_SOURCE_URL: "https://git.example.my/kedai/openkedai",
        OPENKEDAI_SECURITY_HEADERS: "off",
        OPENKEDAI_STRIPE_API_URL: "http://127.0.0.1:12111",
        OPENKEDAI_MYINVOIS: "off",
        OPENKEDAI_MYINVOIS_ENV: "Sandbox",
        OPENKEDAI_MYINVOIS_API_URL: "http://127.0.0.1:12113",
      }),
    ).toMatchObject({
      paymentApis: { stripe: "http://127.0.0.1:12111" },
      myInvois: { enabled: false, environment: "sandbox", apiUrl: "http://127.0.0.1:12113" },
      hubName: "Kedai hub",
      setupCode: "K7QM-2XPA",
      mdns: false,
      publicUrls: ["https://pos.example.my", "http://10.0.0.2:8080"],
      webDir: "/srv/web",
      sourceUrl: "https://git.example.my/kedai/openkedai",
      securityHeaders: false,
    });
    expect(() => loadConfig({ OPENKEDAI_SOURCE_URL: "git@example.my:kedai.git" })).toThrow(
      /OPENKEDAI_SOURCE_URL/,
    );
  });

  it("reads backup settings, with S3 off unless a bucket and keys are given", () => {
    expect(
      loadConfig({ OPENKEDAI_BACKUP_INTERVAL_HOURS: "6", OPENKEDAI_BACKUP_KEEP: "30" }).backup,
    ).toEqual({ intervalHours: 6, keep: 30, recipients: [], s3: undefined });
    expect(loadConfig({ OPENKEDAI_BACKUP_INTERVAL_HOURS: "0" }).backup.intervalHours).toBe(0);
    expect(
      loadConfig({
        OPENKEDAI_BACKUP_S3_URL: "https://s3.us-west-004.backblazeb2.com/kedai-backups/",
        OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID: "key-id",
        OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY: "secret",
        OPENKEDAI_BACKUP_AGE_RECIPIENT: RECIPIENT,
      }).backup.s3,
    ).toEqual({
      url: "https://s3.us-west-004.backblazeb2.com/kedai-backups",
      region: "us-west-004",
      accessKeyId: "key-id",
      secretAccessKey: "secret",
      prefix: "openkedai/",
    });
    const r2 = loadConfig({
      OPENKEDAI_BACKUP_S3_URL: "https://abc.r2.cloudflarestorage.com/kedai",
      OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID: "k",
      OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY: "s",
      OPENKEDAI_BACKUP_S3_REGION: "auto",
      OPENKEDAI_BACKUP_S3_PREFIX: "shop-1",
      OPENKEDAI_BACKUP_AGE_RECIPIENT: RECIPIENT,
    }).backup.s3;
    expect(r2).toMatchObject({ region: "auto", prefix: "shop-1/" });
  });

  it("encrypts backups to the age public keys given (ADR 0031)", () => {
    expect(loadConfig({ OPENKEDAI_BACKUP_AGE_RECIPIENT: RECIPIENT }).backup.recipients).toEqual([
      RECIPIENT,
    ]);
    expect(
      loadConfig({ OPENKEDAI_BACKUP_AGE_RECIPIENT: ` ${RECIPIENT}, ${OTHER_RECIPIENT} ` }).backup
        .recipients,
    ).toEqual([RECIPIENT, OTHER_RECIPIENT]);
    expect(() => loadConfig({ OPENKEDAI_BACKUP_AGE_RECIPIENT: "age1nope" })).toThrow(
      /Invalid OPENKEDAI_BACKUP_AGE_RECIPIENT: "age1nope" is not an age public key/,
    );
    // The private key by mistake: refused, without repeating it.
    let message = "";
    try {
      loadConfig({ OPENKEDAI_BACKUP_AGE_RECIPIENT: IDENTITY });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/this is an age private key/);
    expect(message).not.toContain(IDENTITY);
  });

  it("refuses S3 without an age public key: nothing leaves the hub unencrypted", () => {
    expect(() =>
      loadConfig({
        OPENKEDAI_BACKUP_S3_URL: "https://abc.r2.cloudflarestorage.com/kedai",
        OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID: "k",
        OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY: "s",
      }),
    ).toThrow(/OPENKEDAI_BACKUP_S3_URL is set: also set OPENKEDAI_BACKUP_AGE_RECIPIENT/);
  });

  it("rejects incomplete or invalid backup settings", () => {
    expect(() => loadConfig({ OPENKEDAI_BACKUP_S3_URL: "https://x.example/bucket" })).toThrow(
      /also set OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID/,
    );
    expect(() =>
      loadConfig({
        OPENKEDAI_BACKUP_S3_URL: "bucket",
        OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID: "k",
        OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY: "s",
        OPENKEDAI_BACKUP_AGE_RECIPIENT: RECIPIENT,
      }),
    ).toThrow(/Invalid OPENKEDAI_BACKUP_S3_URL/);
    expect(() => loadConfig({ OPENKEDAI_BACKUP_KEEP: "0" })).toThrow(/OPENKEDAI_BACKUP_KEEP/);
    expect(() => loadConfig({ OPENKEDAI_MYINVOIS_ENV: "preprod" })).toThrow(
      /OPENKEDAI_MYINVOIS_ENV/,
    );
    expect(() => loadConfig({ OPENKEDAI_BACKUP_INTERVAL_HOURS: "daily" })).toThrow(
      /OPENKEDAI_BACKUP_INTERVAL_HOURS/,
    );
  });

  it("uses a hosting platform's address and skips mDNS there", () => {
    expect(loadConfig({ RENDER_EXTERNAL_URL: "https://kedai.onrender.com" })).toMatchObject({
      publicUrls: ["https://kedai.onrender.com"],
      mdns: false,
    });
    expect(loadConfig({ RAILWAY_PUBLIC_DOMAIN: "kedai.up.railway.app" }).publicUrls).toEqual([
      "https://kedai.up.railway.app",
    ]);
    expect(loadConfig({ FLY_APP_NAME: "kedai" }).publicUrls).toEqual(["https://kedai.fly.dev"]);
    // The owner's own settings win.
    expect(
      loadConfig({
        FLY_APP_NAME: "kedai",
        OPENKEDAI_PUBLIC_URL: "https://pos.kedai.my",
        OPENKEDAI_MDNS: "on",
      }),
    ).toMatchObject({ publicUrls: ["https://pos.kedai.my"], mdns: true });
  });

  it("trusts the forwarded client address only when told to, or behind a platform's proxy", () => {
    expect(loadConfig({}).trustProxy).toBe(false);
    expect(loadConfig({ RENDER_EXTERNAL_URL: "https://kedai.onrender.com" }).trustProxy).toBe(1);
    expect(loadConfig({ FLY_APP_NAME: "kedai", OPENKEDAI_TRUST_PROXY: "off" }).trustProxy).toBe(
      false,
    );
    expect(loadConfig({ OPENKEDAI_TRUST_PROXY: "on" }).trustProxy).toBe(true);
    expect(loadConfig({ OPENKEDAI_TRUST_PROXY: "2" }).trustProxy).toBe(2);
    expect(loadConfig({ OPENKEDAI_TRUST_PROXY: "127.0.0.1, 10.0.0.0/8" }).trustProxy).toEqual([
      "127.0.0.1",
      "10.0.0.0/8",
    ]);
    expect(() => loadConfig({ OPENKEDAI_TRUST_PROXY: "everyone" })).toThrow(
      /OPENKEDAI_TRUST_PROXY/,
    );
  });

  it("rejects an invalid port", () => {
    expect(() => loadConfig({ PORT: "eighty" })).toThrow(/Invalid PORT/);
  });
});

/**
 * The compatibility test across a deliberate break (ADR 0038): when the previous release's API
 * version is below this hub's minimum, a normal run can't pass, so the test checks the refusal
 * instead. Each direction must fail cleanly, with the hub saying which side to update.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type ApiRange, versionMismatch } from "@openkedai/sync";
import { freePort, nodeHub } from "../sim/hub";
import { StepError, startDriver } from "./driver";
import type { Outcome } from "./scenario";

/**
 * Whether this release broke with the previous one: this hub no longer serves the previous
 * release's version (a change to money, ADR 0030 and 0035). A break needs the refusal check;
 * anything else the full scenario, as ADR 0036 has it.
 */
export function expectedBreak(previous: ApiRange, current: ApiRange): "none" | "break" {
  return versionMismatch(previous.apiVersion, current) === "app" ? "break" : "none";
}

/**
 * Whether the devices' own words for a failure are the refusal for this reason: the version
 * message both releases give (the hub's 426 answer or the app's own check), naming the side to
 * update. A device that failed for any other reason (a wrong setup code, a crash, a timeout) is
 * not the expected break.
 */
export function isVersionRefusal(message: string, expect: "app" | "hub"): boolean {
  return message.includes(`Update the ${expect}`);
}

const SETUP_CODE = "COMP-TEST";

/** Reads a hub's range from `GET /api/hub`, which answers any version. */
export async function readRange(url: string): Promise<ApiRange> {
  const info = (await (await fetch(`${url}/api/hub`)).json()) as {
    apiVersion: number;
    minApiVersion?: number;
  };
  return { apiVersion: info.apiVersion, minApiVersion: info.minApiVersion };
}

/** Starts a checkout's built hub once, reads its range and stops it. */
export async function hubRange(root: string, dir: string): Promise<ApiRange> {
  mkdirSync(join(dir, "hub-data"), { recursive: true });
  const port = await freePort();
  const hub = nodeHub({
    root,
    dataDir: join(dir, "hub-data"),
    port,
    logFile: join(dir, "hub.log"),
    env: { OPENKEDAI_SETUP_CODE: SETUP_CODE },
  });
  try {
    await hub.start();
    return await readRange(hub.url);
  } finally {
    await hub.stop();
  }
}

/**
 * One direction across a break: the devices try to move a shop to the hub and must fail, and
 * the hub must answer a request carrying the devices' version with 426 and `update: expect`.
 */
export async function runBreakCheck(options: {
  hubRoot: string;
  devicesRoot: string;
  selfRoot: string;
  dir: string;
  log: (message: string) => void;
  /** The API version the devices speak. */
  devicesVersion: number;
  /** The side the hub must say to update: `app` for older devices, `hub` for newer ones. */
  expect: "app" | "hub";
  /** The two ranges, for the summary. */
  from: number;
  to: number;
}): Promise<Outcome> {
  const started = performance.now();
  const seconds = () => (performance.now() - started) / 1000;
  const { dir, log } = options;
  mkdirSync(join(dir, "hub-data"), { recursive: true });
  mkdirSync(join(dir, "devices"), { recursive: true });
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const hub = nodeHub({
    root: options.hubRoot,
    dataDir: join(dir, "hub-data"),
    port,
    logFile: join(dir, "hub.log"),
    env: { OPENKEDAI_SETUP_CODE: SETUP_CODE, OPENKEDAI_PUBLIC_URL: url },
  });
  let driver: Awaited<ReturnType<typeof startDriver>> | undefined;
  let step = "start the hub";
  const fail = (problem: string): Outcome => ({
    pass: false,
    seconds: seconds(),
    problems: [problem],
  });
  try {
    await hub.start();
    step = "start the devices";
    driver = await startDriver({
      root: options.devicesRoot,
      fallbackRoot: options.selfRoot,
      logFile: join(dir, "devices.log"),
    });
    step = "set up a shop and try to move it to the hub";
    log(`  ${step} (must fail)`);
    let refusal: string;
    try {
      await driver.call("first", {
        device: "counter",
        dir: join(dir, "devices"),
        hub: url,
        setupCode: SETUP_CODE,
      });
      return fail("the devices moved a shop to a hub of an API they don't speak");
    } catch (error) {
      if (!(error instanceof StepError)) throw error;
      refusal = error.message;
    }
    if (!isVersionRefusal(refusal, options.expect)) {
      return fail(
        `the devices failed, but not with the version refusal (update the ${options.expect}): ${refusal}`,
      );
    }
    step = `ask the hub with API version ${options.devicesVersion}`;
    log(`  ${step}`);
    const answer = await fetch(`${url}/api/events?after=0`, {
      headers: { "x-openkedai-api": String(options.devicesVersion) },
    });
    const body = (await answer.json().catch(() => ({}))) as { update?: string };
    if (answer.status !== 426 || body.update !== options.expect) {
      return fail(
        `the hub answered version ${options.devicesVersion} with ${answer.status} ${JSON.stringify(body)}, not 426 and update "${options.expect}"`,
      );
    }
    const summary = `expected break, API ${options.from} → ${options.to} (ADR 0038, 0039): the devices were refused ("${refusal.slice(0, 80)}") and the hub said to update the ${options.expect}`;
    return { pass: true, seconds: seconds(), problems: [], summary };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const diagnosis = error instanceof StepError ? error.diagnosis : [];
    return {
      pass: false,
      seconds: seconds(),
      failure: { step, error: message, diagnosis },
      problems: [],
    };
  } finally {
    await driver?.close().catch(() => undefined);
    await hub.stop();
  }
}

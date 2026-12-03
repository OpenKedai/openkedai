/**
 * One direction of the release compatibility test (ADR 0036): a hub from one checkout and two
 * devices from another set up a shop, sell, sync both ways and change the catalog, then must
 * agree on the orders, the events and the catalog revision with no sync error.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { freePort, nodeHub } from "../sim/hub";
import { type Answer, NEEDED_CONTRACT, StepError, startDriver } from "./driver";

export type Outcome = {
  pass: boolean;
  seconds: number;
  /** The step that failed, with the error and the devices' diagnosis. */
  failure?: { step: string; error: string; diagnosis: string[] };
  /** What didn't agree at the end. */
  problems: string[];
  summary?: string;
};

type DeviceState = {
  deviceId: string;
  events: string[];
  closedOrders: string[];
  catalogRevision: number | null;
  products: Record<string, { name: string; price: number }>;
  status: { state?: string; error?: string; rejected?: { id: string; reason: string }[] } | null;
  /** Thousandths on hand per product (contract 3, ADR 0040); absent from older devices. */
  stock?: Record<string, number>;
};

const SETUP_CODE = "COMP-TEST";
/** The devices' contract from which `sell` takes `weighed` (ADR 0039). */
const WEIGHED_CONTRACT = 2;
/** The devices' contract with `receiveStock` and stock in `state` (ADR 0040). */
const STOCK_CONTRACT = 3;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What doesn't agree between the devices, the hub and what was sold. */
export function compare(input: {
  sold: string[];
  edit: { productId: string; name: string; price: number };
  devices: Record<string, DeviceState>;
  hub: { events: string[]; catalogRevision: number };
  /** Stock both devices must hold (ADR 0040): the first device's, once it has any. */
  stock?: Record<string, number>;
}): string[] {
  const problems: string[] = [];
  const hubEvents = new Set(input.hub.events);
  for (const [name, state] of Object.entries(input.devices)) {
    const closed = new Set(state.closedOrders);
    const missing = input.sold.filter((orderId) => !closed.has(orderId));
    if (missing.length > 0) problems.push(`${name}: ${missing.length} sold orders missing`);
    const held = new Set(state.events);
    const notHere = input.hub.events.filter((id) => !held.has(id)).length;
    const notOnHub = state.events.filter((id) => !hubEvents.has(id)).length;
    if (notHere || notOnHub) {
      problems.push(`${name}: ${notHere} hub events missing, ${notOnHub} events not on the hub`);
    }
    if (state.catalogRevision !== input.hub.catalogRevision) {
      problems.push(
        `${name}: catalog revision ${state.catalogRevision}, the hub's ${input.hub.catalogRevision}`,
      );
    }
    const product = state.products[input.edit.productId];
    if (product?.name !== input.edit.name || product?.price !== input.edit.price) {
      problems.push(`${name}: the changed product reads ${JSON.stringify(product ?? null)}`);
    }
    if (state.status?.error) problems.push(`${name}: sync error "${state.status.error}"`);
    if (
      input.stock &&
      JSON.stringify(sorted(state.stock)) !== JSON.stringify(sorted(input.stock))
    ) {
      problems.push(
        `${name}: stock ${JSON.stringify(sorted(state.stock))}, expected ${JSON.stringify(sorted(input.stock))}`,
      );
    }
    for (const rejected of state.status?.rejected ?? []) {
      problems.push(`${name}: the hub refused event ${rejected.id}: ${rejected.reason}`);
    }
  }
  return problems;
}

/** Products with stock other than zero, by id. */
function sorted(stock: Record<string, number> | undefined): [string, number][] {
  return Object.entries(stock ?? {})
    .filter(([, onHand]) => onHand !== 0)
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

export async function runScenario(options: {
  /** The checkout whose built server is the hub. */
  hubRoot: string;
  /** The checkout whose devices run. */
  devicesRoot: string;
  /** This checkout (for tsx). */
  selfRoot: string;
  /** A fresh folder for this direction's data and logs. */
  dir: string;
  log: (message: string) => void;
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
  const call = async (name: string, cmd: string, args: Record<string, unknown> = {}) => {
    step = name;
    log(`  ${name}`);
    return (await driver?.call(cmd, args)) as Answer;
  };

  try {
    await hub.start();
    step = "start the devices";
    driver = await startDriver({
      root: options.devicesRoot,
      fallbackRoot: options.selfRoot,
      logFile: join(dir, "devices.log"),
    });
    if (driver.contract < NEEDED_CONTRACT) {
      throw new StepError(`The devices speak contract ${driver.contract}, not ${NEEDED_CONTRACT}`);
    }

    // The first device sets up the shop, moves it to the hub and sells on its own.
    const counter = "counter";
    const second = "pos-2";
    const sold: string[] = [];
    const sales = (answer: Answer) =>
      (answer.sales as { orderId: string }[]).map((sale) => sale.orderId);
    await call("set up a shop and move it to the hub", "first", {
      device: counter,
      dir: join(dir, "devices"),
      hub: url,
      setupCode: SETUP_CODE,
    });
    await call("start syncing the first device", "startSync", { device: counter });
    await call("open a shift on the first device", "openShift", { device: counter });
    // Stock received on the first device (ADR 0040), only when the devices know the command.
    const withStock = driver.contract >= STOCK_CONTRACT;
    if (withStock) {
      await call("receive 10 of the first product", "receiveStock", {
        device: counter,
        quantity: 10,
      });
    }
    sold.push(
      ...sales(await call("sell 3 orders", "sell", { device: counter, count: 3, seed: 1 })),
    );
    await call("sync the first device", "sync", { device: counter });

    // A second device pairs, sells, and both sync each other's orders through the hub.
    await call("pair a second device", "join", { device: second, by: counter });
    await call("start syncing the second device", "startSync", { device: second });
    await call("open a shift on the second device", "openShift", { device: second });
    sold.push(...sales(await call("sell 2 orders", "sell", { device: second, count: 2, seed: 2 })));
    // A shop's sale (ADR 0038). A release before it ignores the field and sells as before.
    sold.push(
      ...sales(
        await call("sell a retail order", "sell", {
          device: second,
          count: 1,
          seed: 3,
          channel: "retail",
        }),
      ),
    );
    // A weighed sale (ADR 0039), only to devices whose contract knows the field: an older
    // copy would ignore it and the step would test nothing.
    if (driver.contract >= WEIGHED_CONTRACT) {
      sold.push(
        ...sales(
          await call("sell a weighed retail order", "sell", {
            device: second,
            count: 1,
            seed: 4,
            channel: "retail",
            weighed: true,
          }),
        ),
      );
    }
    await call("sync the second device", "sync", { device: second });
    await call("sync the first device", "sync", { device: counter });

    // A catalog change on the second device reaches the first.
    const edit = (await call("change a product on the second device", "editProduct", {
      device: second,
    })) as unknown as { productId: string; name: string; price: number };
    await call("sync the second device", "sync", { device: second });

    // Both catch up (the first learns of the change over the live connection, so allow a
    // few rounds), then everything must agree.
    step = "converge";
    log("  wait for both devices and the hub to agree");
    let problems: string[] = [];
    const deadline = Date.now() + 20_000;
    for (;;) {
      for (const device of [counter, second]) await driver.call("sync", { device });
      const devices = {
        [counter]: (await driver.call("state", { device: counter })) as unknown as DeviceState,
        [second]: (await driver.call("state", { device: second })) as unknown as DeviceState,
      };
      const hubView = (await driver.call("hub", { device: counter })) as unknown as {
        events: string[];
        catalogRevision: number;
      };
      const stock = withStock ? devices[counter]?.stock : undefined;
      problems = compare({ sold, edit, devices, hub: hubView, ...(stock && { stock }) });
      if (withStock && Object.keys(stock ?? {}).length === 0) problems.push("no stock was counted");
      if (problems.length === 0) {
        const stocked = withStock
          ? `, stock of ${Object.keys(stock ?? {}).length} products equal on both devices`
          : "";
        const summary = `${sold.length} orders, ${hubView.events.length} events, catalog revision ${hubView.catalogRevision}${stocked}`;
        return { pass: true, seconds: seconds(), problems, summary };
      }
      if (Date.now() > deadline) return { pass: false, seconds: seconds(), problems };
      await sleep(500);
    }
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

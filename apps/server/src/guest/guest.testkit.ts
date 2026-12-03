import { createHubClient } from "@openkedai/api-client";
import {
  type Event,
  type EventPayloads,
  type OrderEvent,
  type OrderEventType,
  orderBalance,
  replayOrder,
  sen,
} from "@openkedai/core";
import { createEventFactory } from "@openkedai/events";
import { expect } from "vitest";
import { browser, wizard } from "../backoffice/backoffice.testkit";
import { type Device, newDevice, startHub } from "../hub/hub.testkit";
import { tempDir } from "../plugins/kernel.testkit";

export const PUBLIC_URL = "https://kedai.example.my";

/**
 * A shop on a real hub with an `https://` public address (ADR 0028): set up in the browser with
 * the sample menu, a table "5", a kitchen station, and a counter device paired.
 */
export async function qrShop(
  cleanup: (() => Promise<void> | void)[],
  options: Parameters<typeof startHub>[4] = {},
) {
  const hub = await startHub(tempDir(), 0, [], undefined, { publicUrls: [PUBLIC_URL], ...options });
  cleanup.push(() => hub.app.close());
  const owner = browser(hub.url);
  expect((await owner.post("/api/setup", wizard())).status).toBe(200);
  const staffId = (await owner.get("/api/session")).json.staff.id as string;
  const table = (await owner.post("/api/admin/tables", { areaId: null, name: "5" })).json
    .id as string;
  const station = (await owner.post("/api/admin/stations", { name: "Kitchen", categoryIds: [] }))
    .json.id as string;
  const code = async () => (await owner.post("/api/admin/pairing")).json.code as string;
  const counter = await newDevice();
  cleanup.push(() => counter.close());
  const credentials = await createHubClient({ baseUrl: hub.url }).pair({
    code: await code(),
    deviceName: "Counter",
  });
  counter.connect(hub.url, credentials);
  const pos = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  const products = (await pos.catalog()).rows.products;
  const product = (name: string) => {
    const found = products.find((candidate) => candidate.name === name);
    if (!found) throw new Error(`No ${name}`);
    return found;
  };
  const modifiers = (await pos.catalog()).rows.modifiers;
  const modifier = (name: string) => {
    const found = modifiers.find((candidate) => candidate.name === name);
    if (!found) throw new Error(`No ${name}`);
    return found;
  };
  /** Switches QR ordering on (and any other settings) and returns each table's QR address. */
  const switchOn = async (settings: Record<string, unknown> = {}) => {
    const answer = await owner.post("/api/admin/guest", { enabled: true, ...settings });
    expect(answer.status).toBe(200);
    return answer.json as { tables: { id: string; name: string; url: string }[] };
  };
  const tableUrl = async () =>
    ((await owner.get("/api/admin/guest")).json.tables as { id: string; url: string }[]).find(
      (row) => row.id === table,
    )?.url as string;
  return {
    hub,
    owner,
    staffId,
    table,
    station,
    code,
    counter,
    pos,
    product,
    modifier,
    switchOn,
    tableUrl,
  };
}

export type QrShop = Awaited<ReturnType<typeof qrShop>>;

/** A guest's phone: calls the customer API with the code from a QR address, as the page does. */
export function phone(hubUrl: string, url: string, headers: Record<string, string> = {}) {
  const code = url.split("#")[1] ?? "";
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${hubUrl}/guest/api${path}`, {
      method,
      headers: {
        "x-guest-code": code,
        ...headers,
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    // biome-ignore lint/suspicious/noExplicitAny: test helper, callers check shapes.
    return { status: response.status, json: json as any, text, headers: response.headers };
  };
  return {
    code,
    menu: () => call("GET", "/menu"),
    table: () => call("GET", "/table"),
    send: (body: unknown) => call("POST", "/requests", body),
    cancel: (id: string) => call("POST", `/requests/${id}/cancel`, {}),
  };
}

/** Records order events on a device, as its POS would, and wakes its sync. */
export async function record<T extends OrderEventType>(
  device: Device,
  orderId: string,
  type: T,
  payload: EventPayloads[T],
  staffId = "staff-1",
) {
  const { tenantId, outletId, deviceId } = device.identity;
  let seq = await device.open.events.lastDeviceSeq(deviceId);
  const create = createEventFactory({ tenantId, outletId, deviceId, nextDeviceSeq: () => ++seq });
  await device.open.events.append([create(type, payload, { staffId, orderId }) as Event]);
  device.engine.kick();
}

/** Pays an order in full by card and closes it, as the counter would. */
export async function payInFull(device: Device, orderId: string) {
  const order = replayOrder((await device.open.events.forOrder(orderId)) as OrderEvent[]);
  if (!order) throw new Error(`No order ${orderId} on the device`);
  await record(device, orderId, "order.payment_recorded", {
    paymentId: `${orderId}-card`,
    method: "card",
    amount: orderBalance(order),
    rounding: sen(0),
  });
  await record(device, orderId, "order.closed", { receiptNumber: `KL1-T1-${orderId.slice(-4)}` });
}

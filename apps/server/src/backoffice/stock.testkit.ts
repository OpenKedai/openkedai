/** Shared by the stock route tests (ADR 0040): a shop on a real hub, paired devices, a sale. */
import { createHubClient } from "@openkedai/api-client";
import { afterEach, expect } from "vitest";
import { type Device, newDevice, startHub } from "../hub/hub.testkit";
import { browser, wizard } from "./backoffice.testkit";

export type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
export const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

export async function shop() {
  const h = await startHub();
  hubs.push(h);
  const owner = browser(h.url);
  expect((await owner.post("/api/setup", { ...wizard(), sampleMenu: false })).status).toBe(200);
  const product = async (name: string, extra: Record<string, unknown> = {}) => {
    const saved = await owner.post("/api/admin/products", {
      categoryId: null,
      name,
      price: 2500,
      taxCode: "NT",
      ...extra,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    return saved.json.id as string;
  };
  return { h, owner, product };
}

export async function pairedDevice(h: Hub, owner: ReturnType<typeof browser>) {
  const pairing = await owner.post("/api/admin/pairing");
  const device = await newDevice();
  devices.push(device);
  const credentials = await createHubClient({ baseUrl: h.url }).pair({
    code: pairing.json.code,
    deviceName: `Till ${devices.length}`,
  });
  return { device, credentials };
}

export async function sellTee(
  device: Device,
  productId: string,
  orderId: string,
  quantity: number,
) {
  const { createEventFactory } = await import("@openkedai/events");
  const { sen } = await import("@openkedai/core");
  const { tenantId, outletId, deviceId } = device.identity;
  let seq = await device.open.events.lastDeviceSeq(deviceId);
  const create = createEventFactory({ tenantId, outletId, deviceId, nextDeviceSeq: () => ++seq });
  const meta = { staffId: "staff-1", orderId };
  await device.open.events.append([
    create(
      "order.opened",
      {
        channel: "retail",
        pricing: "inclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
      meta,
    ),
    create(
      "order.item_added",
      {
        lineId: "l1",
        productId,
        name: "T-shirt",
        unitPrice: sen(2500),
        quantity,
        modifiers: [],
        tax: { code: "NT", kind: "not_taxable", rateBasisPoints: 0 },
        serviceCharge: false,
      },
      meta,
    ),
    create("order.closed", { receiptNumber: `KL1-${device.identity.code}-${orderId}` }, meta),
  ]);
}

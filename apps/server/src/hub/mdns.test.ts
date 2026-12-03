import { createSocket, type Socket } from "node:dgram";
import { afterEach, describe, expect, it, vi } from "vitest";
import { advertise } from "./mdns";

const held: Socket[] = [];
afterEach(() => {
  for (const socket of held.splice(0)) socket.close();
});

/** A UDP port held without sharing, like another mDNS responder on a NAS that holds 5353. */
async function heldPort(): Promise<number> {
  const socket = createSocket({ type: "udp4", reuseAddr: false });
  held.push(socket);
  await new Promise<void>((resolve) => socket.bind(0, resolve));
  return socket.address().port;
}

describe("mDNS advertising", () => {
  it("carries on without advertising when the mDNS port is taken", async () => {
    const port = await heldPort();
    const log = vi.fn();

    const stop = advertise({ name: "Test hub", port: 8080, hubId: "hub-1" }, log, port);

    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toMatchObject({ code: "EADDRINUSE" });
    await expect(stop()).resolves.toBeUndefined();
  });
});

import type { EventEmitter } from "node:events";
import { networkInterfaces } from "node:os";
import { HUB_API_VERSION, HUB_SERVICE, HUB_TXT } from "@openkedai/sync";
import { Bonjour } from "bonjour-service";

/** Every LAN (non-internal IPv4) address of this machine, as `http://<ip>:<port>`. */
export function lanAddresses(port: number): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((entry) => entry !== undefined && entry.family === "IPv4" && !entry.internal)
    .map((entry) => `http://${entry?.address}:${port}`);
}

/** The hub's mDNS TXT record: its API version and its id (M8.5). */
export function hubTxt(hubId: string): Record<string, string> {
  return { [HUB_TXT.api]: String(HUB_API_VERSION), [HUB_TXT.id]: hubId };
}

/**
 * The host name the hub's mDNS record points at. Not the computer's own name: announcing that
 * clashes with the OS's own responder (mDNSResponder on macOS, avahi on Linux), which then
 * renames the computer (`name-2.local`) and leaves the record pointing at a name nobody answers.
 */
export function hubHost(hubId: string): string {
  return `openkedai-${hubId.toLowerCase().replace(/[^a-z0-9-]/g, "-")}.local`;
}

/**
 * Advertises the hub as `_openkedai._tcp` so devices on the LAN can find it,
 * and find it again when its address changes. Returns a function that stops advertising.
 *
 * Advertising is a convenience, never a reason to stop the hub: when the mDNS port can't be
 * opened (another responder on a NAS holds it without sharing), `log` hears why and the hub
 * carries on without it. `mdnsPort` is for tests; devices only look on 5353.
 */
export function advertise(
  service: { name: string; port: number; hubId: string },
  log: (error: unknown) => void,
  mdnsPort = 5353,
): () => Promise<void> {
  const bonjour = new Bonjour({ port: mdnsPort }, log);
  // multicast-dns reports a failed bind as an "error" event, which bonjour-service doesn't
  // listen for, so without this Node treats it as unhandled and exits.
  const mdns = (bonjour as unknown as { server: { mdns: EventEmitter } }).server.mdns;
  let failed = false;
  mdns.on("error", (error) => {
    if (failed) return;
    failed = true;
    log(error);
    bonjour.destroy();
  });
  bonjour.publish({
    name: service.name,
    type: HUB_SERVICE.type,
    protocol: HUB_SERVICE.protocol,
    port: service.port,
    host: hubHost(service.hubId),
    txt: hubTxt(service.hubId),
  });
  return () =>
    new Promise((resolve) => {
      if (failed) return resolve();
      bonjour.unpublishAll(() => {
        bonjour.destroy();
        resolve();
      });
    });
}

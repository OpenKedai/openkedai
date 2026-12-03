import { createConnection, createServer, type Socket } from "node:net";

/**
 * A TCP proxy between the devices and the hub that can cut the network: while cut, open
 * connections drop and new ones are refused, as when a shop's Wi-Fi goes down. It counts
 * the bytes each way.
 */
export async function networkProxy(target: { host: string; port: number }) {
  const sockets = new Set<Socket>();
  let cut = false;
  const bytes = { up: 0, down: 0 };

  const server = createServer((device) => {
    if (cut) {
      device.destroy();
      return;
    }
    const hub = createConnection(target);
    sockets.add(device);
    sockets.add(hub);
    device.on("data", (chunk: Buffer) => {
      bytes.up += chunk.length;
    });
    hub.on("data", (chunk: Buffer) => {
      bytes.down += chunk.length;
    });
    device.pipe(hub);
    hub.pipe(device);
    const end = () => {
      device.destroy();
      hub.destroy();
      sockets.delete(device);
      sockets.delete(hub);
    };
    device.on("error", end);
    hub.on("error", end);
    device.on("close", end);
    hub.on("close", end);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    url: `http://127.0.0.1:${port}`,
    bytes,
    cut() {
      cut = true;
      for (const socket of sockets) socket.destroy();
      sockets.clear();
    },
    restore() {
      cut = false;
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

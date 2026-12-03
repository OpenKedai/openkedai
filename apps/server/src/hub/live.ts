import websocket from "@fastify/websocket";
import { type LiveServerMessage, liveClientMessageSchema } from "@openkedai/sync";
import type { FastifyInstance } from "fastify";
import { DisplayStates } from "./display-states";
import { findDisplay } from "./display-tokens";
import type { HubRegistry } from "./registry";

type Socket = {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readyState: number;
};

/** Who a socket belongs to: a device, or a customer display following the till `registerId`. */
type Owner = { deviceId: string; registerId?: string };

/** How long a new connection has to say hello with its token. */
const HELLO_TIMEOUT_MS = 5000;

const DISPLAY: LiveServerMessage = { type: "display" };

/**
 * `/api/live` (ADR 0019): a WebSocket per device that only tells it something
 * changed. The device sends `{ type: "hello", token }` first; the hub answers
 * `ready`, then `events` and `catalog` notices for the device's shop.
 *
 * A customer display (ADR 0041) says hello with its display token, tried after the device
 * tokens. It never gets the shop's notices: only `ready`, `display` when its till sent a new
 * state, and `removed`. Its till is told `display` when it connects or leaves.
 */
export class LiveHub {
  /** Open sockets by shop, each with the device or display it belongs to. */
  private readonly sockets = new Map<string, Map<Socket, Owner>>();
  /** Each till's newest display state, in memory. */
  readonly displays = new DisplayStates();

  async register(app: FastifyInstance, registry: HubRegistry): Promise<void> {
    await app.register(websocket, { options: { maxPayload: 4096 } });
    app.get("/api/live", { websocket: true }, (socket) => {
      let tenantId: string | undefined;
      let owner: Owner | undefined;
      const timer = setTimeout(() => socket.close(4401, "Say hello first"), HELLO_TIMEOUT_MS);
      socket.on("message", (data: Buffer) => {
        if (tenantId) return;
        let hello: unknown;
        try {
          hello = JSON.parse(data.toString());
        } catch {
          hello = undefined;
        }
        const parsed = liveClientMessageSchema.safeParse(hello);
        const token = parsed.success ? parsed.data.token : "";
        const device = token ? registry.findDevice(token) : undefined;
        const display =
          device || !token ? undefined : findDisplay(registry.sqlite, token, new Date());
        clearTimeout(timer);
        const found = device ?? display;
        if (!found) {
          socket.close(4401, "This device isn't paired with this hub");
          return;
        }
        tenantId = found.tenantId;
        owner = display
          ? { deviceId: display.deviceId, registerId: display.registerId }
          : { deviceId: found.deviceId };
        const shop = this.sockets.get(tenantId) ?? new Map<Socket, Owner>();
        shop.set(socket, owner);
        this.sockets.set(tenantId, shop);
        socket.send(JSON.stringify({ type: "ready" } satisfies LiveServerMessage));
        if (owner.registerId) this.notifyDevice(tenantId, owner.registerId, DISPLAY);
      });
      socket.on("close", () => {
        clearTimeout(timer);
        if (!tenantId) return;
        const removed = this.sockets.get(tenantId)?.delete(socket);
        // The till goes quiet when its last display leaves.
        if (removed && owner?.registerId) this.notifyDevice(tenantId, owner.registerId, DISPLAY);
      });
    });
  }

  /** Tells every connected device of a shop; displays never hear the shop's notices. */
  broadcast(tenantId: string, message: LiveServerMessage): void {
    const data = JSON.stringify(message);
    for (const [socket, owner] of this.sockets.get(tenantId) ?? []) {
      if (owner.registerId === undefined && socket.readyState === 1) socket.send(data);
    }
  }

  /** Tells one device (its device sockets, not displays) something. */
  notifyDevice(tenantId: string, deviceId: string, message: LiveServerMessage): void {
    const data = JSON.stringify(message);
    for (const [socket, owner] of this.sockets.get(tenantId) ?? []) {
      if (owner.deviceId === deviceId && owner.registerId === undefined && socket.readyState === 1)
        socket.send(data);
    }
  }

  /** Tells the displays following the till `registerId` that it sent a new state. */
  notifyDisplays(tenantId: string, registerId: string): void {
    const data = JSON.stringify(DISPLAY);
    for (const [socket, owner] of this.sockets.get(tenantId) ?? []) {
      if (owner.registerId === registerId && socket.readyState === 1) socket.send(data);
    }
  }

  /** Whether a device has a live connection open (displays don't count). */
  isConnected(tenantId: string, deviceId: string): boolean {
    for (const owner of this.sockets.get(tenantId)?.values() ?? []) {
      if (owner.deviceId === deviceId && owner.registerId === undefined) return true;
    }
    return false;
  }

  /** How many display connections follow the till `registerId`. */
  watching(tenantId: string, registerId: string): number {
    let count = 0;
    for (const owner of this.sockets.get(tenantId)?.values() ?? []) {
      if (owner.registerId === registerId) count += 1;
    }
    return count;
  }

  /**
   * Tells a removed device or display so, then closes its connections. A removed till's display
   * state is forgotten, and its displays show idle; a removed display's till is told.
   */
  disconnect(tenantId: string, deviceId: string): void {
    const shop = this.sockets.get(tenantId);
    this.displays.drop(tenantId, deviceId);
    for (const [socket, owner] of shop ?? []) {
      if (owner.deviceId !== deviceId) continue;
      if (socket.readyState === 1) {
        socket.send(JSON.stringify({ type: "removed" } satisfies LiveServerMessage));
      }
      socket.close(4401, "This device was removed from the hub");
      shop?.delete(socket);
      if (owner.registerId) this.notifyDevice(tenantId, owner.registerId, DISPLAY);
    }
    this.notifyDisplays(tenantId, deviceId);
  }

  connections(tenantId: string): number {
    return this.sockets.get(tenantId)?.size ?? 0;
  }

  closeAll(): void {
    for (const shop of this.sockets.values())
      for (const socket of shop.keys()) socket.close(1001, "Hub stopping");
    this.sockets.clear();
  }
}

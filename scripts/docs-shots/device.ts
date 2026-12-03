/**
 * A POS device without a screen, for staging the docs screenshots' shop: its own SQLite file and
 * the POS app's own logic (apps/pos/src/pos), paired with the hub and synced by the same
 * SyncEngine the app runs, like the stress test's devices (scripts/sim/device.ts). The sales it
 * writes are the app's own events, stamped by this process's clock (clock.ts), so the script
 * places each one at the time of day it wants.
 */
import { join } from "node:path";
import { cashDue, type Order, orderBill, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog, loadFloor, type Product } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { SyncEngine } from "@openkedai/sync";
import { clock } from "../../apps/pos/src/pos/attendance";
import { loadPosContext, type PosContext, scopeOf } from "../../apps/pos/src/pos/context";
import { defaultClient, type HubConnection, joinHub } from "../../apps/pos/src/pos/hub";
import {
  addItem,
  cashRoundingIncrement,
  openOrder,
  pay,
  record,
} from "../../apps/pos/src/pos/orders";
import { openShift } from "../../apps/pos/src/pos/shifts";

/** An item on an order: name, quantity, modifiers, and optionally a note and a seat. */
export type Line = { item: string; qty?: number; mods?: string[]; note?: string; seat?: number };

type Modifier = { id: string; name: string; price: number };

export class HeadlessDevice {
  readonly ctx: PosContext;
  private readonly database: OpenDatabase;
  private readonly connection: HubConnection;
  private readonly products: Product[];
  private readonly modifiers: Map<string, Modifier>;

  private constructor(
    ctx: PosContext,
    database: OpenDatabase,
    connection: HubConnection,
    products: Product[],
    modifiers: Map<string, Modifier>,
  ) {
    this.ctx = ctx;
    this.database = database;
    this.connection = connection;
    this.products = products;
    this.modifiers = modifiers;
  }

  /** Pairs a new device with a code from the back office. */
  static async join(dir: string, hubUrl: string, code: string, name: string) {
    const open = await openDatabase(join(dir, `${name.replace(/\W+/g, "-")}.sqlite`));
    const connection = await joinHub(open.db, open.events, {
      address: hubUrl,
      code,
      deviceName: name,
    });
    const ctx = await loadPosContext(open.db, open.events, malaysia);
    if (!ctx) throw new Error(`${name} didn't join the hub`);
    const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
    const modifiers = new Map(
      catalog.modifierGroups.flatMap((group) => group.modifiers.map((m) => [m.name, m] as const)),
    );
    return new HeadlessDevice(ctx, open, connection, catalog.products, modifiers);
  }

  async staffId(pin: string): Promise<string> {
    const member = await findStaffByPin(this.ctx.db, scopeOf(this.ctx), pin);
    if (!member) throw new Error(`No staff member has PIN ${pin}`);
    return member.id;
  }

  async openShift(staffId: string, float: number): Promise<void> {
    await openShift(this.ctx, staffId, sen(float));
  }

  async clock(staffId: string, kind: "in" | "out"): Promise<void> {
    await clock(this.ctx, staffId, staffId, kind);
  }

  /** Opens an order: at a table (by name), or takeaway. */
  async open(staffId: string, table?: string): Promise<Order> {
    if (!table) return openOrder(this.ctx, staffId, { channel: "takeaway" });
    const floor = await loadFloor(this.ctx.db, scopeOf(this.ctx));
    const found = floor.tables.find((row) => row.name === table);
    if (!found) throw new Error(`No table ${table}`);
    return openOrder(this.ctx, staffId, {
      channel: "dine_in",
      tableId: found.id,
      tableNumber: found.name,
    });
  }

  async add(staffId: string, orderId: string, lines: Line[]): Promise<Order> {
    let order: Order | undefined;
    for (const line of lines) {
      const product = this.products.find((p) => p.name === line.item);
      if (!product) throw new Error(`No item ${line.item}`);
      const modifiers = (line.mods ?? []).map((name) => {
        const found = this.modifiers.get(name);
        if (!found) throw new Error(`No modifier ${name}`);
        return found;
      });
      order = await addItem(this.ctx, staffId, orderId, {
        product,
        modifiers: modifiers as never,
        quantity: line.qty ?? 1,
        ...(line.note && { note: line.note }),
      });
      if (line.seat) {
        const lineId = order.lines.at(-1)?.lineId ?? "";
        order = await record(this.ctx, staffId, orderId, "order.item_changed", {
          lineId,
          seat: line.seat,
        });
      }
    }
    if (!order) throw new Error("No lines");
    return order;
  }

  /** Sends every line not sent yet, as Send to kitchen does. */
  async sendToKitchen(staffId: string, order: Order): Promise<Order> {
    const lineIds = order.lines.filter((line) => !line.sentToKitchen).map((line) => line.lineId);
    return record(this.ctx, staffId, order.id, "order.sent_to_kitchen", { lineIds });
  }

  async printBill(staffId: string, orderId: string): Promise<void> {
    await record(this.ctx, staffId, orderId, "order.bill_printed", {});
  }

  /** Pays the whole bill: cash (exact, rounded), card or DuitNow QR. */
  async pay(staffId: string, order: Order, method: "cash" | "card" | "qr"): Promise<void> {
    const total = orderBill(order).total;
    const result =
      method === "cash"
        ? await pay(this.ctx, staffId, order.id, {
            method: "cash",
            tendered: cashDue(total, { increment: await cashRoundingIncrement(this.ctx) }).due,
          })
        : await pay(this.ctx, staffId, order.id, { method, reference: "" });
    if (!result.closed) throw new Error(`Order ${order.id} didn't close`);
  }

  async releaseTable(staffId: string, orderId: string): Promise<void> {
    await record(this.ctx, staffId, orderId, "order.table_released", {});
  }

  /** Sends everything to the hub and stops. */
  async sync(): Promise<void> {
    const engine = new SyncEngine({
      db: this.ctx.db,
      events: this.ctx.events,
      tenantId: this.ctx.tenantId,
      deviceId: this.ctx.deviceId,
      api: defaultClient(this.connection.url, this.connection.token),
      onStatus: () => {},
    });
    engine.start();
    try {
      for (let i = 0; (await engine.pendingCount()) > 0; i++) {
        if (i > 300) throw new Error("The headless device couldn't send its sales");
        engine.kick();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    } finally {
      await engine.stop();
    }
  }

  close(): void {
    this.database.close();
  }
}

import { join } from "node:path";
import {
  type AnyEvent,
  cashDue,
  type Money,
  type Order,
  orderBill,
  type SalesChannel,
  sen,
} from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import {
  findStaffByPin,
  loadCatalog,
  newId,
  type Product,
  saveProduct,
  stockLevels,
} from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { SyncEngine, type SyncStatus } from "@openkedai/sync";
import {
  currentOutlet,
  loadPosContext,
  type PosContext,
  scopeOf,
} from "../../apps/pos/src/pos/context";
import {
  createPairing,
  defaultClient,
  type HubConnection,
  joinHub,
  moveShopToHub,
} from "../../apps/pos/src/pos/hub";
import {
  addItem,
  cashRoundingIncrement,
  openOrder,
  pay,
  record,
  taxSnapshotFor,
} from "../../apps/pos/src/pos/orders";
import { setUp } from "../../apps/pos/src/pos/setup";
import { currentShift, openShift } from "../../apps/pos/src/pos/shifts";
import type { DeviceStock } from "../../apps/pos/src/pos/stock-projection";

const PIN = "1234";

/** A small, repeatable random sequence (mulberry32), so a run can be replayed. */
export function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
  };
}

export type Sale = {
  orderId: string;
  deviceId: string;
  total: Money;
  collected: Money;
  /** Thousandths of a kilogram of the weighed line, when the sale had one (ADR 0039). */
  weighed?: number;
};

/** The weighed product sales use (ADR 0039), as in the retail sample goods. */
const BANANAS = { name: "Bananas", price: 590, unit: "kg", scaleCode: 101 } as const;

/**
 * A POS device without a screen: its own SQLite file and the POS app's own services
 * (apps/pos/src/pos) for setting up, joining a hub, shifts and payments, synced by the same
 * SyncEngine the app runs.
 */
export class SimDevice {
  private engine: SyncEngine | undefined;
  status: SyncStatus | undefined;
  readonly name: string;
  readonly ctx: PosContext;
  readonly connection: HubConnection;
  private readonly open: OpenDatabase;
  private readonly staffId: string;
  private readonly products: Product[];
  /** This device's own stock projection (ADR 0040): the POS context's, as the app keeps it. */
  readonly stock: DeviceStock;

  private constructor(parts: {
    name: string;
    open: OpenDatabase;
    ctx: PosContext;
    connection: HubConnection;
    staffId: string;
    products: Product[];
  }) {
    this.name = parts.name;
    this.open = parts.open;
    this.ctx = parts.ctx;
    this.connection = parts.connection;
    this.staffId = parts.staffId;
    this.products = parts.products;
    this.stock = parts.ctx.stock;
  }

  private static async ready(name: string, open: OpenDatabase, connection: HubConnection) {
    const ctx = await loadPosContext(open.db, open.events, malaysia);
    if (!ctx) throw new Error(`${name} isn't set up`);
    const staff = await findStaffByPin(ctx.db, scopeOf(ctx), PIN);
    if (!staff) throw new Error(`${name} has no staff with PIN ${PIN}`);
    const { products } = await loadCatalog(ctx.db, scopeOf(ctx));
    return new SimDevice({ name, open, ctx, connection, staffId: staff.id, products });
  }

  /** The shop's first device: set up with the sample menu, then moved to the hub. */
  static async first(dir: string, hubUrl: string, setupCode: string): Promise<SimDevice> {
    const open = await openDatabase(join(dir, "counter.sqlite"));
    await setUp(open.db, malaysia, {
      outletName: "Kedai Stress",
      ownerName: "Aminah",
      pin: PIN,
      taxRegistrationNumber: "W10-1808-32000123",
      sampleMenu: true,
    });
    const ctx = await loadPosContext(open.db, open.events, malaysia);
    if (!ctx) throw new Error("setup failed");
    const connection = await moveShopToHub(ctx, { address: hubUrl, setupCode });
    return SimDevice.ready("counter", open, connection);
  }

  /** Another device, paired with a code from `by`. */
  static async join(dir: string, name: string, by: SimDevice): Promise<SimDevice> {
    const open = await openDatabase(join(dir, `${name}.sqlite`));
    const pairing = await createPairing(by.connection);
    const connection = await joinHub(open.db, open.events, {
      address: by.connection.url,
      code: pairing.code,
      deviceName: name,
    });
    return SimDevice.ready(name, open, connection);
  }

  get deviceId(): string {
    return this.ctx.deviceId;
  }

  startSync(): void {
    this.engine = new SyncEngine({
      db: this.ctx.db,
      events: this.ctx.events,
      tenantId: this.ctx.tenantId,
      deviceId: this.ctx.deviceId,
      api: defaultClient(this.connection.url, this.connection.token),
      onStatus: (status) => {
        this.status = status;
      },
    });
    this.engine.start();
  }

  async openShiftIfNeeded(): Promise<void> {
    if (!(await currentShift(this.ctx))) await openShift(this.ctx, this.staffId, sen(20_000));
  }

  /**
   * Rings up 1–3 items and pays in cash, card or QR, as a cashier would: dine-in, takeaway or a
   * shop's retail sale (ADR 0038), unless `channel` says which. With `weighed`, one more line
   * sells 0.050 to 3.000 kg of bananas at RM5.90/kg (ADR 0039), adding them to the menu first
   * if this device's catalog has none.
   */
  async sell(
    rng: ReturnType<typeof random>,
    channel?: SalesChannel,
    options: { weighed?: boolean } = {},
  ): Promise<Sale> {
    channel ??= rng.pick(["dine_in", "takeaway", "retail"] as const);
    let order: Order = await openOrder(this.ctx, this.staffId, {
      channel,
      ...(channel === "dine_in" && { tableNumber: String(1 + Math.floor(rng.next() * 20)) }),
    });
    const lines = 1 + Math.floor(rng.next() * 3);
    for (let n = 0; n < lines; n++) {
      order = await addItem(this.ctx, this.staffId, order.id, {
        product: rng.pick(this.products.filter((product) => !product.unit)),
        modifiers: [],
        quantity: 1 + Math.floor(rng.next() * 2),
      });
    }
    let weighed: number | undefined;
    if (options.weighed) {
      weighed = 50 + Math.floor(rng.next() * 2951);
      order = await this.addWeighed(order.id, weighed);
    }
    const total = orderBill(order).total;
    const method = rng.pick(["cash", "cash", "card", "qr"] as const);
    const result =
      method === "cash"
        ? await pay(this.ctx, this.staffId, order.id, {
            method: "cash",
            tendered: cashDue(total, { increment: await cashRoundingIncrement(this.ctx) }).due,
          })
        : await pay(this.ctx, this.staffId, order.id, { method, reference: "" });
    if (!result.closed) throw new Error(`Order ${order.id} didn't close`);
    // The POS starts a catch-up after a close (ADR 0040); the sim waits for it.
    await this.stock.catchUp();
    this.engine?.kick();
    const collected = result.order.payments.reduce((sum, p) => sum + p.amount, 0) as Money;
    return {
      orderId: order.id,
      deviceId: this.deviceId,
      total,
      collected,
      ...(weighed !== undefined && { weighed }),
    };
  }

  /**
   * Adds a weighed line of bananas as the till does (ADR 0039): the product's price per kg and
   * the weight in grams, with the unit. Recorded directly, so a checkout whose `addItem` doesn't
   * write units yet still sells by weight.
   */
  private async addWeighed(orderId: string, grams: number): Promise<Order> {
    const scope = scopeOf(this.ctx);
    let bananas = (await loadCatalog(this.ctx.db, scope)).products.find(
      (product) => product.name === BANANAS.name && product.unit === BANANAS.unit,
    );
    if (!bananas) {
      await saveProduct(this.ctx.db, scope, {
        categoryId: null,
        name: BANANAS.name,
        price: BANANAS.price,
        taxCode: "NT",
        serviceCharge: false,
        sendToKitchen: false,
        unit: BANANAS.unit,
        scaleCode: BANANAS.scaleCode,
      });
      this.engine?.kick();
      bananas = (await loadCatalog(this.ctx.db, scope)).products.find(
        (product) => product.name === BANANAS.name,
      ) as Product;
    }
    const outlet = await currentOutlet(this.ctx);
    return record(this.ctx, this.staffId, orderId, "order.item_added", {
      lineId: newId(),
      productId: bananas.id,
      name: bananas.name,
      unitPrice: sen(bananas.price),
      quantity: grams,
      unit: BANANAS.unit,
      modifiers: [],
      tax: taxSnapshotFor(this.ctx, outlet, bananas),
      serviceCharge: bananas.serviceCharge,
    });
  }

  /** Goods received on this device (ADR 0040): every product it sells, `quantity` pieces each. */
  async receiveAll(quantity: number): Promise<void> {
    await this.receiveLines(
      this.products
        .filter((product) => !product.unit)
        .map((product) => ({ productId: product.id, quantity: quantity * 1000 })),
    );
  }

  /** Goods received on this device (ADR 0040): `quantity` thousandths of one product. */
  async receive(productId: string, quantity: number): Promise<void> {
    await this.receiveLines([{ productId, quantity }]);
  }

  private async receiveLines(lines: { productId: string; quantity: number }[]): Promise<void> {
    const event = this.ctx.createEvent(
      "stock.received",
      { movementId: newId(), lines, reference: `${this.name}-delivery` },
      { staffId: this.staffId },
    );
    await this.ctx.events.append([event]);
    await this.stock.catchUp();
    this.engine?.kick();
  }

  /** This device's stock levels, caught up: product id → thousandths on hand. */
  async stockLevels(): Promise<Map<string, number>> {
    await this.stock.catchUp();
    return stockLevels(this.ctx.db, scopeOf(this.ctx));
  }

  async pending(): Promise<number> {
    return this.engine ? this.engine.pendingCount() : 0;
  }

  kick(): void {
    this.engine?.kick();
  }

  /** Every event this device holds: its own and, once synced, everyone else's. */
  async allEvents(): Promise<AnyEvent[]> {
    const all: AnyEvent[] = [];
    let cursor = 0;
    for (;;) {
      const page = await this.ctx.events.since(cursor, 1000);
      all.push(...page.events);
      if (page.events.length === 0) return all;
      cursor = page.cursor;
    }
  }

  async close(): Promise<void> {
    await this.engine?.stop();
    this.open.close();
  }
}

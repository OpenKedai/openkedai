import {
  buildReceipt,
  isCustomLine,
  type Order,
  type OrderLine,
  orderParts,
  type PosExtras,
  type ReceiptOptions,
} from "@openkedai/core";
import {
  createPrintJobStore,
  getLocalSetting,
  getPrinter,
  listPrinters,
  listStaff,
  loadCatalog,
  loadStations,
  newId,
  schema,
  setLocalSetting,
} from "@openkedai/db";
import {
  kitchenTicket,
  kitchenTicketJob,
  receiptJob,
  type ShiftReportContext,
  shiftReportJob,
  testPageJob,
} from "@openkedai/escpos";
import { isoWithOffset } from "@openkedai/events";
import { bilingual, createTranslator, type Locale, type Translate } from "@openkedai/i18n";
import {
  type PrinterConfig,
  type PrinterRole,
  type PrinterTransport,
  PrintQueue,
} from "@openkedai/printer";
import { currentDevice, currentOutlet, type PosContext, scopeOf } from "./context";
import { getOrder, type PaymentResult, record } from "./orders";
import { receiptBarcodeOn } from "./receipt-lookup";
import { reportFor } from "./shifts";

const AUTO_RECEIPT = "print.auto_receipt";

export type Printing = {
  queue: PrintQueue;
  /** The device's own language: job names on screen, test pages and shift reports. */
  t: Translate;
  /** POS items from the hub's plugins (ADR 0018), for receipt blocks. */
  extras?: () => PosExtras;
};

type Languages = {
  receiptLanguage: Locale;
  receiptSecondLanguage: Locale | null;
  kitchenLanguage: Locale | null;
};

/** Receipt labels in the shop's receipt language, and its second one if set (ADR 0021). */
export function receiptTranslator(outlet: Languages): Translate {
  const first = createTranslator(outlet.receiptLanguage);
  const second = outlet.receiptSecondLanguage;
  return second && second !== outlet.receiptLanguage
    ? bilingual(first, createTranslator(second))
    : first;
}

/** Kitchen tickets in the kitchen's language, or the receipt language. */
export function kitchenTranslator(outlet: Languages): Translate {
  return createTranslator(outlet.kitchenLanguage ?? outlet.receiptLanguage);
}

/** The print queue for this device, on its own database. */
export function createPrintQueue(ctx: PosContext, transport: PrinterTransport): PrintQueue {
  return new PrintQueue({
    store: createPrintJobStore(ctx.db, scopeOf(ctx)),
    transport,
    printer: (id) => getPrinter(ctx.db, id),
    newId,
    now: ctx.now,
  });
}

export function devicePrinters(ctx: PosContext): Promise<PrinterConfig[]> {
  return listPrinters(ctx.db, { ...scopeOf(ctx), deviceId: ctx.deviceId });
}

async function printersFor(ctx: PosContext, role: PrinterRole): Promise<PrinterConfig[]> {
  return (await devicePrinters(ctx)).filter(
    (printer) => printer.enabled && printer.roles.includes(role),
  );
}

/**
 * Whether this device sends orders to the kitchen: it has a kitchen printer, or the shop has
 * kitchen display stations (ADR 0026), which read the sends from the hub.
 */
export async function sendsToKitchen(ctx: PosContext): Promise<boolean> {
  if ((await printersFor(ctx, "kitchen")).length > 0) return true;
  return (await loadStations(ctx.db, scopeOf(ctx))).length > 0;
}

/** Whether receipts print by themselves when an order is paid. On by default. */
export async function autoPrintsReceipts(ctx: PosContext): Promise<boolean> {
  return (await getLocalSetting(ctx.db, AUTO_RECEIPT)) !== "false";
}

export async function setAutoPrintReceipts(ctx: PosContext, on: boolean): Promise<void> {
  await setLocalSetting(ctx.db, AUTO_RECEIPT, on ? "true" : "false");
}

/** Staff by id, and devices: QR orders accepted on their own are the hub's QR device's (ADR 0028). */
async function staffNames(ctx: PosContext): Promise<Map<string, string>> {
  const devices = await ctx.db
    .select({ id: schema.devices.id, name: schema.devices.name })
    .from(schema.devices);
  const staff = await listStaff(ctx.db, scopeOf(ctx));
  return new Map([...devices, ...staff].map((member) => [member.id, member.name]));
}

/**
 * Queues the order's receipt on every receipt printer: a split bill's part with `partId`,
 * and the bill to check before paying with `bill`. Returns how many jobs were queued.
 */
export async function printReceipt(
  ctx: PosContext,
  { queue, t, extras }: Printing,
  orderId: string,
  options: ReceiptOptions = {},
): Promise<number> {
  const printers = await printersFor(ctx, "receipt");
  if (printers.length === 0) return 0;
  const [order, outlet, names, code] = await Promise.all([
    getOrder(ctx, orderId),
    currentOutlet(ctx),
    staffNames(ctx),
    receiptBarcodeOn(ctx),
  ]);
  const receipt = buildReceipt(
    order,
    outlet,
    names,
    {
      // Plugin blocks belong on receipts, not on a bill to check.
      receiptBlocks: options.bill ? [] : (extras?.().receiptBlocks ?? []),
      language: outlet.receiptLanguage,
      currency: ctx.pack.currency,
    },
    { ...options, code },
  );
  const labels = receiptTranslator(outlet);
  const label = options.bill
    ? t("receipt.bill")
    : t("receipt.number", { number: receipt.receiptNumber ?? order.id.slice(-4).toUpperCase() });
  for (const printer of printers) {
    const bytes = receiptJob(receipt, {
      profile: printer.profile,
      t: labels,
      currency: ctx.pack.currency,
    });
    await queue.enqueue(printer.id, "receipt", label, bytes);
  }
  return printers.length;
}

/**
 * Prints a paid order's receipt by itself, when receipts do (after a sale, or a card payment
 * found on coming back to the app): the part's on a split bill. Returns how many jobs were queued.
 */
export async function printPaidReceipt(
  ctx: PosContext,
  printing: Printing,
  paid: PaymentResult,
): Promise<number> {
  if (!paid.closed && !paid.partClosed) return 0;
  if (!(await autoPrintsReceipts(ctx))) return 0;
  const options = paid.partClosed ? { partId: paid.partClosed } : {};
  return printReceipt(ctx, printing, paid.order.id, options);
}

/**
 * Records that the bill was presented (the table shows "bill printed") and prints it to
 * check before paying: one per unpaid part on a split bill. Returns how many jobs were queued.
 */
export async function printBill(
  ctx: PosContext,
  printing: Printing,
  staffId: string,
  orderId: string,
): Promise<number> {
  const order = await record(ctx, staffId, orderId, "order.bill_printed", {});
  const parts = orderParts(order).filter((part) => !part.closed);
  if (parts.length === 0) return printReceipt(ctx, printing, orderId, { bill: true });
  let jobs = 0;
  for (const part of parts) {
    jobs += await printReceipt(ctx, printing, orderId, { bill: true, partId: part.partId });
  }
  return jobs;
}

/**
 * Lines still to send: not voided or moved, not sent yet, and for items that go to the kitchen.
 * A custom amount line has no product and never goes (ADR 0038). A line whose product was
 * archived after it was ordered still goes, whatever that product's setting was (the catalog holds
 * active products only): taking an item off the menu doesn't cancel what was ordered, and a spare
 * ticket costs less than a missed dish. Tested in `printing.test.ts`.
 */
export async function unsentKitchenLines(ctx: PosContext, order: Order): Promise<OrderLine[]> {
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  const toKitchen = new Map(catalog.products.map((product) => [product.id, product.sendToKitchen]));
  return order.lines.filter(
    (line) =>
      !line.voided &&
      !line.moved &&
      !line.sentToKitchen &&
      !isCustomLine(line) &&
      toKitchen.get(line.productId) !== false,
  );
}

/**
 * Tells the kitchen that items it already has moved to another table (ADR 0025), so food
 * goes to the right place. Items the kitchen didn't have yet go with the next ticket.
 */
export async function printMovedToKitchen(
  ctx: PosContext,
  printing: Printing,
  from: Order,
  to: Order,
): Promise<void> {
  const moved = to.lines.filter(
    (line) => line.movedFrom?.orderId === from.id && line.sentToKitchen && !line.voided,
  );
  if (moved.length === 0 || from.tableNumber === to.tableNumber) return;
  await printKitchen(
    ctx,
    printing,
    await printersFor(ctx, "kitchen"),
    to,
    moved,
    moved[0]?.sentToKitchen?.at ?? isoWithOffset(ctx.now()),
    from,
  );
}

/**
 * Sends the order's new kitchen items: records `order.sent_to_kitchen`, which kitchen
 * displays show (ADR 0026), and queues a ticket on every kitchen printer. Does nothing
 * without either, so items still count as unsent if one is added later.
 */
export async function sendToKitchen(
  ctx: PosContext,
  printing: Printing,
  staffId: string,
  orderId: string,
): Promise<number> {
  const printers = await printersFor(ctx, "kitchen");
  const order = await getOrder(ctx, orderId);
  const lines = await unsentKitchenLines(ctx, order);
  if (lines.length === 0 || order.status !== "open" || !(await sendsToKitchen(ctx))) return 0;

  const event = ctx.createEvent(
    "order.sent_to_kitchen",
    { lineIds: lines.map((line) => line.lineId) },
    { staffId, orderId },
  );
  await ctx.events.append([event]);
  await printKitchen(ctx, printing, printers, order, lines, event.occurredAt);
  return lines.length;
}

/**
 * Prints kitchen tickets for lines the hub already sent to the kitchen: QR orders it accepted
 * (ADR 0028). Returns how many jobs were queued.
 */
export async function printKitchenLines(
  ctx: PosContext,
  printing: Printing,
  orderId: string,
  lineIds: readonly string[],
): Promise<number> {
  const printers = await printersFor(ctx, "kitchen");
  const order = await getOrder(ctx, orderId);
  const lines = order.lines.filter((line) => lineIds.includes(line.lineId) && line.sentToKitchen);
  if (printers.length === 0 || lines.length === 0) return 0;
  const time = lines[0]?.sentToKitchen?.at ?? isoWithOffset(ctx.now());
  await printKitchen(ctx, printing, printers, order, lines, time);
  return printers.length;
}

/** Tells the kitchen a line it already has was voided. */
export async function printVoidToKitchen(
  ctx: PosContext,
  printing: Printing,
  orderId: string,
  lineId: string,
) {
  const order = await getOrder(ctx, orderId);
  const line = order.lines.find((candidate) => candidate.lineId === lineId);
  if (!line?.voided || !line.sentToKitchen) return;
  await printKitchen(
    ctx,
    printing,
    await printersFor(ctx, "kitchen"),
    order,
    [line],
    line.voided.at,
  );
}

async function printKitchen(
  ctx: PosContext,
  { queue, t }: Printing,
  printers: PrinterConfig[],
  order: Order,
  lines: OrderLine[],
  time: string,
  movedFrom?: Order,
) {
  if (printers.length === 0) return;
  const [names, outlet] = await Promise.all([staffNames(ctx), currentOutlet(ctx)]);
  const labels = kitchenTranslator(outlet);
  const from =
    movedFrom &&
    (movedFrom.tableNumber
      ? labels("receipt.table", { number: movedFrom.tableNumber })
      : labels(`channel.${movedFrom.channel}`));
  const ticket = kitchenTicket(
    order,
    lines.map((line) => line.lineId),
    {
      staffName: names.get(lines[0]?.added.by ?? "") ?? "",
      time,
      ...(from && { movedFrom: from }),
    },
  );
  const label = ticket.tableNumber
    ? t("receipt.table", { number: ticket.tableNumber })
    : t(`channel.${ticket.channel}`);
  for (const printer of printers) {
    await queue.enqueue(
      printer.id,
      "kitchen",
      label,
      kitchenTicketJob(ticket, { profile: printer.profile, t: labels }),
    );
  }
}

export async function printTestPage({ queue, t }: Printing, printer: PrinterConfig) {
  const bytes = testPageJob({ profile: printer.profile, t, printerName: printer.name });
  await queue.enqueue(printer.id, "test", t("print.test.title"), bytes);
}

/** What a shift report shows besides the report itself: names, time and the blind-close setting. */
export async function shiftReportContext(
  ctx: PosContext,
  t: Translate,
): Promise<ShiftReportContext> {
  const [outlet, device, names] = await Promise.all([
    currentOutlet(ctx),
    currentDevice(ctx),
    staffNames(ctx),
  ]);
  return {
    t,
    currency: ctx.pack.currency,
    outletName: outlet.name,
    deviceName: `${device.name} (${device.code})`,
    staffNames: names,
    printedAt: isoWithOffset(ctx.now()),
    hideExpected: outlet.shiftBlindClose,
  };
}

/**
 * Queues a shift's report on every receipt printer: the Z-report once the shift
 * is closed, an X-report (so far) while it is open. Returns how many jobs were queued.
 */
export async function printShiftReport(
  ctx: PosContext,
  { queue, t }: Printing,
  shiftId: string,
): Promise<number> {
  const printers = await printersFor(ctx, "receipt");
  if (printers.length === 0) return 0;
  const [report, context] = await Promise.all([
    reportFor(ctx, shiftId),
    shiftReportContext(ctx, t),
  ]);
  const label = `${t(`report.title.${report.kind}`)} ${t("report.shift", { number: report.number })}`;
  for (const printer of printers) {
    const bytes = shiftReportJob(report, { ...context, profile: printer.profile });
    await queue.enqueue(printer.id, "report", label, bytes);
  }
  return printers.length;
}

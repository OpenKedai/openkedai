import type { SalesChannel } from "../country";
import type { Order, OrderLine, Stamp } from "../order/types";
import type { MeasureUnit } from "../quantity";

/**
 * Which lines a kitchen station shows: those of its categories, or every line when none.
 * `clearWhenPaid` takes a paid order's tickets off the screen, for shops that serve before
 * the guests pay; a pay-first shop leaves it off, or every ticket would go at Charge.
 */
export type KitchenRoute = {
  stationId: string;
  categoryIds: readonly string[];
  clearWhenPaid?: boolean;
};

/** A line on a kitchen display ticket; voided and moved lines stay, marked, so cooks stop. */
export type TicketLine = {
  lineId: string;
  /** Pieces, or thousandths of `unit` for a line sold by weight or length (ADR 0039). */
  quantity: number;
  unit?: MeasureUnit;
  name: string;
  modifiers: string[];
  note?: string;
  seat?: number;
  state: "cook" | "voided" | "moved";
  /** When this station finished the line. */
  bumped?: Stamp;
};

/** One send to the kitchen of one order, as a station sees it (ADR 0026). */
export type StationTicket = {
  /** `<order id>@<time sent>`: stable, so a screen keeps its place across refreshes. */
  id: string;
  orderId: string;
  /** The order's short reference, as on printed kitchen tickets. */
  reference: string;
  channel: SalesChannel;
  tableNumber?: string;
  /** Order fields marked for the kitchen (ADR 0018), with their current values. */
  fields: { label: string; value: string }[];
  sentAt: string;
  sentBy: string;
  /** Set when the lines were moved here from another order the kitchen already had them on. */
  movedFrom?: string;
  lines: TicketLine[];
  /** When every line left to cook was finished at this station: the last bump. */
  bumped?: Stamp;
  /** Done without a bump: nothing is left to cook, or the order was paid (`clearWhenPaid`). */
  cleared?: { at: string; reason: "nothingToCook" | "paid" };
};

/**
 * A station's tickets from orders (ADR 0026), oldest first: one per send to the kitchen, and
 * one for lines that arrived already sent from another order. `categoryOf` gives a product's
 * category; a product without one shows only on a station that takes every category.
 */
export function stationTickets(
  orders: readonly Order[],
  route: KitchenRoute,
  categoryOf: (productId: string) => string | undefined,
): StationTicket[] {
  const routed = (line: OrderLine) => {
    if (route.categoryIds.length === 0) return true;
    const category = categoryOf(line.productId);
    return category !== undefined && route.categoryIds.includes(category);
  };
  const tickets: StationTicket[] = [];
  for (const order of orders) {
    const sends = new Map<string, { sent: Stamp; from?: string; lines: OrderLine[] }>();
    for (const line of order.lines) {
      if (!line.sentToKitchen || !routed(line)) continue;
      const key = line.sentToKitchen.at;
      // Lines that arrive in one move share its time, and the order they came from.
      const send = sends.get(key) ?? {
        sent: line.sentToKitchen,
        from: line.movedFrom?.orderId,
        lines: [],
      };
      send.lines.push(line);
      sends.set(key, send);
    }
    for (const { sent, from, lines } of sends.values()) {
      tickets.push(ticket(order, sent, from, lines, route));
    }
  }
  return tickets.sort(
    (a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.orderId.localeCompare(b.orderId),
  );
}

function ticket(
  order: Order,
  sent: Stamp,
  movedFrom: string | undefined,
  lines: OrderLine[],
  route: KitchenRoute,
): StationTicket {
  const items = lines.map((line) => ticketLine(line, route.stationId));
  // Voided and moved lines stay on the ticket, but there's nothing to finish for them.
  const toCook = items.filter((line) => line.state === "cook");
  const bumps = toCook.map((line) => line.bumped);
  const last =
    toCook.length > 0 && bumps.every((stamp) => stamp !== undefined)
      ? latest(bumps as Stamp[])
      : undefined;
  const cleared = last ? undefined : clearedAt(order, lines, toCook.length, route);
  return {
    id: `${order.id}@${sent.at}`,
    orderId: order.id,
    reference: order.id.slice(-4).toUpperCase(),
    channel: order.channel,
    ...(order.tableNumber && { tableNumber: order.tableNumber }),
    fields: (order.fields ?? [])
      .filter((field) => field.kitchen)
      .map(({ label, value }) => ({ label, value })),
    sentAt: sent.at,
    sentBy: sent.by,
    ...(movedFrom !== undefined && { movedFrom }),
    lines: items,
    ...(last && { bumped: last }),
    ...(cleared && { cleared }),
  };
}

function latest<T extends { at: string }>(stamps: readonly T[]): T {
  return stamps.reduce((last, stamp) =>
    Date.parse(stamp.at) > Date.parse(last.at) ? stamp : last,
  );
}

function clearedAt(
  order: Order,
  lines: readonly OrderLine[],
  toCook: number,
  route: KitchenRoute,
): StationTicket["cleared"] {
  if (toCook === 0) {
    const gone = lines.flatMap((line) =>
      [line.voided, line.moved].filter((stamp) => stamp !== undefined),
    );
    return { at: latest(gone).at, reason: "nothingToCook" };
  }
  if (route.clearWhenPaid && order.closed) return { at: order.closed.at, reason: "paid" };
  return undefined;
}

function ticketLine(line: OrderLine, stationId: string): TicketLine {
  const bumped = line.bumped?.[stationId];
  return {
    lineId: line.lineId,
    quantity: line.quantity,
    ...(line.unit && { unit: line.unit }),
    name: line.name,
    modifiers: line.modifiers.map((modifier) => modifier.name),
    ...(line.note && { note: line.note }),
    ...(line.seat !== undefined && { seat: line.seat }),
    state: line.voided ? "voided" : line.moved ? "moved" : "cook",
    ...(bumped && { bumped }),
  };
}

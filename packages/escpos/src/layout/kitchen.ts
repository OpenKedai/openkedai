import { formatQuantity, type MeasureUnit, type Order } from "@openkedai/core";
import type { Translate } from "@openkedai/i18n";
import type { PrinterProfile } from "../profile";
import { wrap } from "../text";
import { dateTime } from "./format";
import { finish, printQr, start } from "./receipt";

/** What the kitchen needs: what to make, for whom, and when. No prices. */
export type KitchenTicket = {
  /** Short reference staff can call out, e.g. the last 4 characters of the order id. */
  reference: string;
  channel: Order["channel"];
  tableNumber?: string;
  time: string;
  staffName: string;
  items: {
    /** Pieces, or thousandths of `unit` for an item sold by weight or length (ADR 0039). */
    quantity: number;
    unit?: MeasureUnit;
    name: string;
    modifiers: string[];
    note?: string;
    voided?: boolean;
  }[];
  /** Order fields marked for the kitchen (ADR 0018), e.g. a pager number. */
  fields?: { label: string; value: string }[];
  reprint: boolean;
  /** Items moved here from another table or order (ADR 0025), e.g. `Table 5`. */
  movedFrom?: string;
};

/** The ticket for some of an order's lines (the ones just sent to the kitchen). */
export function kitchenTicket(
  order: Order,
  lineIds: readonly string[],
  {
    staffName,
    time,
    reprint = false,
    movedFrom,
  }: { staffName: string; time: string; reprint?: boolean; movedFrom?: string },
): KitchenTicket {
  const fields = (order.fields ?? [])
    .filter((field) => field.kitchen)
    .map(({ label, value }) => ({ label, value }));
  return {
    reference: order.id.slice(-4).toUpperCase(),
    channel: order.channel,
    ...(order.tableNumber && { tableNumber: order.tableNumber }),
    time,
    staffName,
    reprint,
    ...(movedFrom && { movedFrom }),
    ...(fields.length > 0 && { fields }),
    items: order.lines
      .filter((line) => lineIds.includes(line.lineId))
      .map((line) => ({
        quantity: line.quantity,
        ...(line.unit && { unit: line.unit }),
        name: line.name,
        modifiers: line.modifiers.map((modifier) => modifier.name),
        ...(line.note && { note: line.note }),
        ...(line.voided && { voided: true }),
      })),
  };
}

export function kitchenTicketJob(
  ticket: KitchenTicket,
  { profile, t }: { profile: PrinterProfile; t: Translate },
): Uint8Array {
  const width = profile.columns;
  const half = Math.floor(width / 2);
  const p = start(profile);

  if (ticket.reprint)
    p.align("center")
      .bold(true)
      .line(`*** ${t("kitchen.reprint")} ***`)
      .bold(false)
      .align("left");
  if (ticket.movedFrom) {
    p.align("center").bold(true);
    for (const line of wrap(`*** ${t("kitchen.moved", { from: ticket.movedFrom })} ***`, width)) {
      p.line(line);
    }
    p.bold(false).align("left");
  }
  p.bold(true).size(2, 2);
  const heading = ticket.tableNumber
    ? t("receipt.table", { number: ticket.tableNumber })
    : t(`channel.${ticket.channel}`);
  for (const line of wrap(heading, half)) p.line(line);
  p.size(1, 1).bold(false);
  p.line(`${t("kitchen.order", { reference: ticket.reference })}  ${dateTime(ticket.time)}`);
  if (ticket.staffName) p.line(ticket.staffName);
  if (ticket.fields?.length) {
    p.bold(true);
    for (const field of ticket.fields) {
      for (const line of wrap(`${field.label}: ${field.value}`, width)) p.line(line);
    }
    p.bold(false);
  }
  p.line("=".repeat(width));

  for (const item of ticket.items) {
    p.bold(true).size(1, 2);
    const prefix = item.voided ? `${t("kitchen.voided")} ` : "";
    // `0.850 kg Ikan siakap` for an item sold by weight or length, `2 x Teh tarik` otherwise.
    const what = item.unit
      ? `${formatQuantity(item.quantity, item.unit)} ${item.name}`
      : `${item.quantity} x ${item.name}`;
    for (const line of wrap(`${prefix}${what}`, width)) p.line(line);
    p.size(1, 1).bold(false);
    for (const modifier of item.modifiers) {
      for (const line of wrap(`- ${modifier}`, width - 2)) p.line(`  ${line}`);
    }
    if (item.note) {
      for (const line of wrap(`* ${item.note}`, width - 2)) p.line(`  ${line}`);
    }
  }
  return finish(p, profile);
}

/** A short page to check a printer is reachable and the column count is right. */
export function testPageJob({
  profile,
  t,
  printerName,
}: {
  profile: PrinterProfile;
  t: Translate;
  printerName: string;
}): Uint8Array {
  const p = start(profile);
  p.align("center").bold(true).size(2, 2).line(t("print.test.title")).size(1, 1).bold(false);
  for (const line of wrap(t("print.test.body", { printer: printerName }), profile.columns))
    p.line(line);
  p.line(t("print.test.columns", { columns: profile.columns }));
  p.align("left").line(
    "1234567890".repeat(Math.ceil(profile.columns / 10)).slice(0, profile.columns),
  );
  printQr(p.align("center"), "https://github.com/OpenKedai/openkedai", profile);
  return finish(p, profile);
}

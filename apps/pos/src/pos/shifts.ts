import {
  type Event,
  type EventPayloads,
  type Money,
  type Order,
  type OrderEvent,
  replayOrder,
  replayShift,
  type Shift,
  type ShiftEvent,
  type ShiftEventType,
  type ShiftReport,
  shiftReport,
} from "@openkedai/core";
import { getLocalSetting, newId, setLocalSetting } from "@openkedai/db";
import type { PosContext } from "./context";

const SHIFTS_REQUIRED = "shifts.required";

/** Thrown when a payment needs an open shift and there is none. */
export class ShiftRequiredError extends Error {
  constructor() {
    super("Open a shift before taking payments");
    this.name = "ShiftRequiredError";
  }
}

/**
 * Whether this device must have a shift open to take payments. On by default,
 * so every sale lands in a Z-report; a phone that only takes orders can turn it off.
 */
export async function shiftsRequired(ctx: PosContext): Promise<boolean> {
  return (await getLocalSetting(ctx.db, SHIFTS_REQUIRED)) !== "false";
}

export async function setShiftsRequired(ctx: PosContext, on: boolean): Promise<void> {
  await setLocalSetting(ctx.db, SHIFTS_REQUIRED, on ? "true" : "false");
}

export async function getShift(ctx: PosContext, shiftId: string): Promise<Shift> {
  const events = (await ctx.events.forShift(shiftId)).filter(isShiftEvent);
  const shift = replayShift(events);
  if (!shift) throw new Error(`Shift ${shiftId} not found`);
  return shift;
}

/** This device's latest shift, open or closed, or null before the first one. */
export async function latestShift(ctx: PosContext): Promise<Shift | null> {
  const [shiftId] = await ctx.events.shiftIds(ctx.deviceId, 1);
  return shiftId ? getShift(ctx, shiftId) : null;
}

/** The shift open on this device, if any. */
export async function currentShift(ctx: PosContext): Promise<Shift | null> {
  const shift = await latestShift(ctx);
  return shift?.status === "open" ? shift : null;
}

/** The shift a payment taken now belongs to; throws when shifts are required and none is open. */
export async function shiftForPayment(ctx: PosContext): Promise<Shift | null> {
  const shift = await currentShift(ctx);
  if (!shift && (await shiftsRequired(ctx))) throw new ShiftRequiredError();
  return shift;
}

export async function openShift(ctx: PosContext, staffId: string, openingFloat: Money) {
  const latest = await latestShift(ctx);
  if (latest?.status === "open") throw new Error("A shift is already open on this device");
  return record(ctx, staffId, "shift.opened", {
    shiftId: newId(),
    number: (latest?.number ?? 0) + 1,
    openingFloat,
  });
}

/** Cash paid into or out of the drawer that isn't a sale, e.g. a float top-up or a supplier. */
export async function moveCash(
  ctx: PosContext,
  staffId: string,
  movement: { direction: "in" | "out"; amount: Money; reason: string },
): Promise<Shift> {
  const shift = await requireOpen(ctx);
  if (movement.amount <= 0) throw new RangeError("Enter an amount");
  if (!movement.reason.trim()) throw new Error("A reason is required");
  return record(ctx, staffId, "shift.cash_movement", {
    shiftId: shift.id,
    ...movement,
    reason: movement.reason.trim(),
  });
}

/** Closes the shift with the cash counted in the drawer, and returns its Z-report. */
export async function closeShift(
  ctx: PosContext,
  staffId: string,
  countedCash: Money,
): Promise<ShiftReport> {
  const shift = await requireOpen(ctx);
  await record(ctx, staffId, "shift.closed", { shiftId: shift.id, countedCash });
  return reportFor(ctx, shift.id);
}

/**
 * The report for a shift: an X-report (with the open orders count) while it is
 * open, its Z-report once closed.
 */
export async function reportFor(ctx: PosContext, shiftId: string): Promise<ShiftReport> {
  const events = await ctx.events.forShift(shiftId);
  const shift = replayShift(events.filter(isShiftEvent));
  if (!shift) throw new Error(`Shift ${shiftId} not found`);
  const orderIds = [...new Set(events.flatMap((event) => event.orderId ?? []))];
  const orders = await Promise.all(orderIds.map((orderId) => loadOrder(ctx, orderId)));
  const openOrders = shift.status === "open" ? (await ctx.events.openOrderIds()).length : 0;
  return shiftReport(
    shift,
    orders.filter((order): order is Order => order !== null),
    { openOrders },
  );
}

/** This device's recent shifts, newest first. */
export async function recentShifts(ctx: PosContext, limit = 20): Promise<Shift[]> {
  const ids = await ctx.events.shiftIds(ctx.deviceId, limit);
  return Promise.all(ids.map((shiftId) => getShift(ctx, shiftId)));
}

async function requireOpen(ctx: PosContext): Promise<Shift> {
  const shift = await currentShift(ctx);
  if (!shift) throw new Error("No shift is open on this device");
  return shift;
}

async function record<T extends ShiftEventType>(
  ctx: PosContext,
  staffId: string,
  type: T,
  payload: EventPayloads[T],
): Promise<Shift> {
  const event = ctx.createEvent(type, payload, { staffId });
  await ctx.events.append([event as Event]);
  return getShift(ctx, payload.shiftId);
}

async function loadOrder(ctx: PosContext, orderId: string): Promise<Order | null> {
  return replayOrder((await ctx.events.forOrder(orderId)) as OrderEvent[]);
}

function isShiftEvent(event: Event): event is ShiftEvent {
  return event.type.startsWith("shift.");
}

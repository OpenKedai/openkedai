import { consolidate, consolidatedTotals, type Order, type Period } from "@openkedai/core";
import { checkBusinessProfile } from "@openkedai/country-my";
import type { Outlet } from "@openkedai/db";
import {
  consolidatedInvoice,
  documentsOf,
  MyInvoisBusyError,
  type MyInvoisClient,
} from "@openkedai/myinvois";
import type { PluginLogger, PluginStorage } from "@openkedai/plugin-sdk";
import { type DocumentRecord, DocumentRecords, monthState } from "./records";

/** Malaysia's time, which receipts and the e-invoice's months follow. */
const MALAYSIA_OFFSET_MS = 8 * 3_600_000;

/** What the plugin reads of a shop: its outlet and the orders of a period. */
export type ShopReader = {
  outlet(): Promise<Outlet | undefined>;
  orders(period: Period): Promise<Order[]>;
};

export type RunOptions = {
  storage: PluginStorage;
  log: PluginLogger;
  shop: ShopReader;
  /** Undefined until the owner enters the shop's client ID and secret. */
  client: MyInvoisClient | undefined;
  refunds: "net" | "gross";
  /** The day of the month from which last month is sent, 1–7. */
  sendDay: number;
  now: Date;
};

/** Why the last run couldn't send, for the back office; cleared by a run that could. */
export type Blocker = { at: string; reason: "profile" | "busy" | "error"; message?: string };

/** `YYYY-MM` of the month before the one `now` is in, in Malaysia. */
export function previousMonth(now: Date): string {
  const local = new Date(now.getTime() + MALAYSIA_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth(); // 0-based: this is last month's 1-based number
  return month === 0 ? `${year - 1}-12` : `${year}-${String(month).padStart(2, "0")}`;
}

/** The first and last day of a `YYYY-MM` month. */
export function monthPeriod(month: string): Period {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/**
 * One run of the job: follow up the documents MyInvois is still checking, then send last
 * month once its day has come and it hasn't been sent. A month that went wrong waits for the
 * owner to send it again from the back office, after fixing what MyInvois said.
 */
export async function runMyInvois(options: RunOptions): Promise<void> {
  if (!options.client) return;
  if (!(await followUp(options))) return;
  const local = new Date(options.now.getTime() + MALAYSIA_OFFSET_MS);
  if (local.getUTCDate() < options.sendDay) return;
  const month = previousMonth(options.now);
  const records = new DocumentRecords(options.storage);
  if (monthState(records.latest(month)) !== "not sent") return;
  if (options.storage.kv.get(`empty:${month}`)) return;
  await sendMonth(month, options);
}

/** Sends a month: its first try, or the next one after a problem. */
export async function sendMonth(
  month: string,
  options: RunOptions,
): Promise<{ sent: number } | { blocked: Blocker }> {
  const { storage, client, now } = options;
  const block = (blocker: Omit<Blocker, "at">) => {
    const full = { ...blocker, at: now.toISOString() };
    storage.kv.set("blocker", full);
    return { blocked: full };
  };
  const retryAt = storage.kv.get<string>("retryAt");
  if (retryAt && retryAt > now.toISOString()) return block({ reason: "busy" });
  if (!client) return block({ reason: "error", message: "No MyInvois client ID and secret" });

  const outlet = await options.shop.outlet();
  const profile = outlet?.businessProfile;
  if (!outlet || !profile || checkBusinessProfile(profile, outlet).length > 0) {
    return block({ reason: "profile" });
  }
  const period = monthPeriod(month);
  const consolidation = consolidate(await options.shop.orders(period), period, {
    refunds: options.refunds,
  });
  if (consolidation.days.length === 0) {
    storage.kv.set(`empty:${month}`, true);
    storage.kv.delete("blocker");
    return { sent: 0 };
  }

  const records = new DocumentRecords(storage);
  const attempt = (records.latest(month)[0]?.attempt ?? 0) + 1;
  const groups = documentsOf(consolidation.days);
  const documents = groups.map((days, index) => {
    const base = `${outlet.code}-CON-${month.replace("-", "")}-${index + 1}`;
    const codeNumber = attempt === 1 ? base : `${base}-${attempt}`;
    const json = JSON.stringify(
      consolidatedInvoice({
        id: codeNumber,
        issuedAt: now,
        period,
        days,
        supplier: { profile, phone: outlet.phone, sstNumber: outlet.taxRegistrationNumber },
      }),
    );
    const { payable } = consolidatedTotals(days);
    const receipts = days.reduce((total, day) => total + day.receipts.count, 0);
    return { codeNumber, json, part: index + 1, payable, receipts };
  });

  try {
    const result = await client.submit(documents);
    const at = now.toISOString();
    for (const document of documents) {
      const accepted = result.accepted.find((a) => a.codeNumber === document.codeNumber);
      const rejected = result.rejected.find((r) => r.codeNumber === document.codeNumber);
      records.save({
        codeNumber: document.codeNumber,
        month,
        part: document.part,
        attempt,
        submissionUid: result.submissionUid || null,
        uuid: accepted?.uuid ?? null,
        status: accepted ? "Submitted" : "Rejected",
        longId: null,
        problems: rejected ? [rejected.message] : accepted ? [] : ["MyInvois didn't say"],
        payable: document.payable,
        receipts: document.receipts,
        submittedAt: at,
        updatedAt: at,
      });
    }
    storage.kv.delete("blocker");
    options.log.info("Sent a consolidated e-invoice", { month, documents: documents.length });
    return { sent: documents.length };
  } catch (error) {
    return block(failure(error, options));
  }
}

/** Asks MyInvois about documents still being checked. False when MyInvois can't answer now. */
async function followUp(options: RunOptions): Promise<boolean> {
  const { storage, client, now } = options;
  if (!client) return false;
  const records = new DocumentRecords(storage);
  const bySubmission = new Map<string, DocumentRecord[]>();
  for (const record of records.waiting()) {
    if (!record.submissionUid) continue;
    bySubmission.set(record.submissionUid, [
      ...(bySubmission.get(record.submissionUid) ?? []),
      record,
    ]);
  }
  try {
    for (const [uid, waiting] of bySubmission) {
      const status = await client.submission(uid);
      for (const record of waiting) {
        const found = status.documents.find((d) => d.uuid === record.uuid);
        if (!found || found.status === "Submitted") continue;
        const problems =
          found.status === "Invalid" && record.uuid ? await client.problems(record.uuid) : [];
        records.save({
          ...record,
          status: found.status === "Cancelled" ? "Invalid" : found.status,
          longId: found.longId ?? null,
          problems: found.status === "Cancelled" ? ["Cancelled"] : problems,
          updatedAt: now.toISOString(),
        });
      }
    }
    return true;
  } catch (error) {
    const blocker = failure(error, options);
    storage.kv.set("blocker", { ...blocker, at: now.toISOString() });
    return false;
  }
}

function failure(error: unknown, options: RunOptions): Omit<Blocker, "at"> {
  if (error instanceof MyInvoisBusyError) {
    const until = new Date(options.now.getTime() + error.retryAfter * 1000);
    options.storage.kv.set("retryAt", until.toISOString());
    return { reason: "busy", message: error.message };
  }
  const message = error instanceof Error ? error.message : String(error);
  options.log.warn("MyInvois failed", { message });
  return { reason: "error", message };
}

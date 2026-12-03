import type { Translate } from "@openkedai/i18n";
import type { PrinterProfile } from "../profile";
import { wrap } from "../text";
import { dateTime } from "./format";
import { finish, printQr, start } from "./receipt";

/**
 * A slip with a QR code for one party at one table (ADR 0028), printed when staff seat them.
 * The code stops working once the party pays, so a slip left on the table orders nothing. With
 * `autoAccept` (the shop's setting when it printed) it says orders go straight to the kitchen.
 */
export function tableCodeSlipJob(
  slip: { shopName: string; tableName: string; url: string; time: string; autoAccept?: boolean },
  { profile, t }: { profile: PrinterProfile; t: Translate },
): Uint8Array {
  const width = profile.columns;
  const half = Math.floor(width / 2);
  const p = start(profile).align("center");
  p.bold(true);
  for (const line of wrap(slip.shopName, width)) p.line(line);
  p.size(2, 2);
  for (const line of wrap(t("receipt.table", { number: slip.tableName }), half)) p.line(line);
  p.size(1, 1).line("");
  for (const line of wrap(t("print.qr.title"), width)) p.line(line);
  p.bold(false);
  printQr(p, slip.url, profile);
  const steps = slip.autoAccept ? t("print.qr.stepsAuto") : t("print.qr.steps");
  for (const line of wrap(steps, width)) p.line(line);
  p.line("");
  for (const line of wrap(t("print.qr.party"), width)) p.line(line);
  p.line(dateTime(slip.time));
  return finish(p, profile);
}

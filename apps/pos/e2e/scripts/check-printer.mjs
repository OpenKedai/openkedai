// Checks what the pretend printer (scripts/virtual-printer.ts) printed during the printer flow
// (e2e/flows/printer.yaml): the test page, the kitchen ticket sent at Charge, and the receipt twice
// (printed by itself after payment, then from Print receipt), each with the shop's name, the items
// and the total the flow saw on screen. Exits 1, naming what is missing, if any of it didn't
// arrive. Each job in the log is the printer's readable text of the ESC/POS bytes
// (packages/escpos describe()), with commands as [TAGS].
//
//   node apps/pos/e2e/scripts/check-printer.mjs $E2E_OUT/printer.log
import { readFileSync } from "node:fs";

const log = readFileSync(process.argv[2], "utf8");
// "--- job from <address>, <n> bytes, <time> ---" starts each job.
const jobs = log.split(/^--- job from .*---$/m).slice(1);
console.log(`${jobs.length} print jobs`);

/** The flow's sale: the café's sample menu, as checkout showed it (total RM18.68, cash RM18.70). */
const SHOP = "Kedai Kopi Aminah";
const plain = (job) => job.replace(/\[[^\]]*\]/g, "");
const has = (job, ...patterns) =>
  patterns.every((p) => (typeof p === "string" ? plain(job).includes(p) : p.test(plain(job))));

const checks = [
  ["a test page", 1, (job) => has(job, "Test print", "If you can read this, Counter is set up.")],
  [
    "a kitchen ticket with both items",
    1,
    (job) => has(job, /1 x Nasi Lemak/, /1 x Teh Tarik/, /Kurang manis/) && !has(job, "Total"),
  ],
  [
    "a receipt with the shop, its number, the items and the total",
    2,
    (job) =>
      has(
        job,
        SHOP,
        "Receipt K1-T1-0001",
        /1 x Nasi Lemak\s+12\.90/,
        /1 x Teh Tarik\s+3\.20/,
        /Subtotal\s+16\.10/,
        /Service charge 10%\s+1\.61/,
        /SST SR6 6%\s+0\.97/,
        /Total\s+RM18\.68/,
        /Rounding adj\.\s+0\.02/,
        /Cash\s+18\.70/,
      ),
  ],
];

let failed = false;
for (const [what, atLeast, matches] of checks) {
  const found = jobs.filter(matches).length;
  const ok = found >= atLeast;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}: ${found} (at least ${atLeast})`);
  if (!ok) failed = true;
}
if (failed) {
  console.log("\nThe printer's log:\n");
  console.log(log);
  process.exit(1);
}

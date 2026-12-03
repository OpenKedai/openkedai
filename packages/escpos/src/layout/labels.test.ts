import { sen } from "@openkedai/core";
import { createTranslator } from "@openkedai/i18n";
import { expect, describe as group, it } from "vitest";
import { describe } from "../describe";
import { PROFILE_58MM, PROFILE_80MM } from "../profile";
import { type LabelData, labelJob } from "./labels";

const t = createTranslator("en");
const currency = { symbol: "RM", minorUnits: 2 };

const labels: LabelData[] = [
  {
    name: "Beras Wangi Cap Rambutan 5kg",
    price: sen(2690),
    taxIncluded: false,
    code: "0400100000014",
    sku: "BRS-5",
    copies: 1,
  },
  { name: "花生糖 Peanut candy", price: sen(1290), taxIncluded: true, unit: "kg", copies: 1 },
  { name: "Kopi O kampung", price: sen(850), taxIncluded: true, code: "KOPI-O-250", copies: 1 },
];

const visible = (text: string) =>
  text
    .replace(/\[[^\]]*\]/g, "")
    .split("\n")
    .filter((line) => line !== "");

group("shelf labels", () => {
  it("prints labels on 58 mm without a cutter, parted by dashed lines", async () => {
    const out = describe(labelJob(labels, { profile: PROFILE_58MM, t, currency }));
    await expect(out).toMatchFileSnapshot("./__snapshots__/labels-58mm.txt");
    for (const line of visible(out)) expect(line.length).toBeLessThanOrEqual(32);
    expect(out.match(/-{32}/g)).toHaveLength(3);
    // The Chinese name is an image line; the per-kg price; no bars for the item without a code.
    expect(out).toContain("RM12.90 / kg");
    expect(out).toMatch(/\[IMAGE 384x\d+\]/);
    expect(out).toContain("0400100000014\n");
    expect(out).not.toContain("[CUT");
  });

  it("prints copies with the printer's own bars and cuts between them on 80 mm", async () => {
    const profile = { ...PROFILE_80MM, barcode: "native" as const };
    const first = labels[0] as LabelData;
    const out = describe(labelJob([{ ...first, copies: 2 }], { profile, t, currency }));
    await expect(out).toMatchFileSnapshot("./__snapshots__/labels-80mm-native.txt");
    for (const line of visible(out)) expect(line.length).toBeLessThanOrEqual(48);
    expect(out.match(/\[BARCODE EAN13 0400100000014\]/g)).toHaveLength(2);
    expect(out.match(/\[CUT partial\]/g)).toHaveLength(2);
  });

  it("prints a code too wide for the paper as digits only", () => {
    const code = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-ABCDEFGHIJ";
    const out = describe(
      labelJob([{ name: "Screws", price: sen(10), taxIncluded: false, code, copies: 1 }], {
        profile: PROFILE_58MM,
        t,
        currency,
      }),
    );
    expect(out).not.toContain("[IMAGE");
    expect(out).toContain(code);
  });

  it("refuses copies outside 1 to 99", () => {
    const first = labels[0] as LabelData;
    for (const copies of [0, 100, 1.5]) {
      expect(() =>
        labelJob([{ ...first, copies }], { profile: PROFILE_58MM, t, currency }),
      ).toThrow(RangeError);
    }
  });
});

import { createTranslator, LOCALES } from "@openkedai/i18n";
import { expect, describe as group, it } from "vitest";
import { describe } from "../describe";
import { PROFILE_58MM, PROFILE_80MM } from "../profile";
import { tableCodeSlipJob } from "./guest";

const slip = {
  shopName: "Kedai Kopi Aminah",
  tableName: "Patio 12",
  url: "https://kedai.example.my/guest/#AbCdEfGhIjKlMnOpQrStUv",
  time: "2026-10-28T19:05:00+08:00",
};

group("a table's QR slip (ADR 0028)", () => {
  it("prints the table, the code and what to do", () => {
    const text = describe(
      tableCodeSlipJob(slip, { profile: PROFILE_80MM, t: createTranslator("en") }),
    );
    expect(text).toContain("Kedai Kopi Aminah");
    expect(text).toContain("Table Patio 12");
    expect(text).toContain("Scan to order");
    expect(text).toContain("This code is for your party only.");
    expect(text).toMatchSnapshot();
  });

  it("says orders go straight to the kitchen when the shop accepts them on its own", () => {
    const t = createTranslator("en");
    // The steps wrap onto several lines: read them as one.
    const steps = (autoAccept: boolean) =>
      describe(tableCodeSlipJob({ ...slip, autoAccept }, { profile: PROFILE_80MM, t })).replace(
        /\n/g,
        " ",
      );
    expect(steps(true)).toContain("It goes straight to the kitchen.");
    expect(steps(true)).not.toContain("Staff confirm it");
    // Staff confirm each order otherwise, as before.
    expect(steps(false)).toContain("Staff confirm it.");
  });

  it("fits 58 mm paper in every language", () => {
    for (const locale of LOCALES) {
      for (const autoAccept of [false, true]) {
        const text = describe(
          tableCodeSlipJob(
            { ...slip, autoAccept },
            { profile: PROFILE_58MM, t: createTranslator(locale) },
          ),
        );
        expect(text).toContain("[IMAGE");
      }
    }
  });
});

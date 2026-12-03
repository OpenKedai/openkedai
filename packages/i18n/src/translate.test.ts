import { describe, expect, it } from "vitest";
import { en, type MessageKey } from "./catalogs/en";
import { ms } from "./catalogs/ms";
import { zhHans } from "./catalogs/zh-hans";
import { acceptLanguageTags, matchLocale } from "./locales";
import { bilingual, createTranslator } from "./translate";

const placeholders = (message: string) =>
  [...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("createTranslator", () => {
  it("fills placeholders", () => {
    const t = createTranslator("en");
    expect(t("register.charge", { amount: "RM18.68" })).toBe("Charge RM18.68");
    expect(t("app.name")).toBe("OpenKedai");
    expect(t("register.charge", {})).toBe("Charge {amount}");
  });

  it("speaks Malay and Simplified Chinese", () => {
    expect(createTranslator("ms")("cart.total")).toBe(ms["cart.total"]);
    expect(createTranslator("zh-Hans")("cart.total")).toBe(zhHans["cart.total"]);
    expect(createTranslator("zh-Hans")("cart.total")).not.toBe(en["cart.total"]);
  });
});

describe.each([
  ["ms", ms],
  ["zh-Hans", zhHans],
] as const)("the %s catalog", (_locale, catalog) => {
  it("has every English key and no others", () => {
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
  });

  it("keeps every placeholder, so no value goes missing", () => {
    const wrong = (Object.keys(en) as MessageKey[]).filter(
      (key) => placeholders(catalog[key]).join() !== placeholders(en[key]).join(),
    );
    expect(wrong).toEqual([]);
  });

  it("has no empty messages", () => {
    expect(Object.entries(catalog).filter(([, message]) => !message.trim())).toEqual([]);
  });
});

describe("bilingual", () => {
  const t = bilingual(createTranslator("en"), createTranslator("ms"));

  it("puts both languages on labels", () => {
    expect(t("cart.total")).toBe(`Total / ${ms["cart.total"]}`);
  });

  it("puts both languages on a label followed by one value, printing the value once", () => {
    expect(t("receipt.number", { number: "K1-0042" })).toBe("Receipt / Resit K1-0042");
    expect(t("receipt.staff", { name: "Mei Ling" })).toBe("Served by / Dilayan oleh Mei Ling");
    expect(t("receipt.sst", { number: "W10-1808" })).toBe("SST No. / No. SST W10-1808");
    expect(t("cart.serviceCharge", { rate: "10%" })).toBe("Service charge / Caj perkhidmatan 10%");
    // The first language's own punctuation before the value goes.
    const zh = bilingual(createTranslator("zh-Hans"), createTranslator("en"));
    expect(zh("receipt.staff", { name: "Mei Ling" })).toBe("服务员 / Served by Mei Ling");
  });

  it("keeps messages with several values, and ones that read the same, in the first language", () => {
    expect(t("receipt.taxLine", { code: "SR8", rate: "8%", amount: "10.00" })).toBe(
      "SR8 8% on 10.00",
    );
    expect(t("cart.tax", { code: "SR8", rate: "8%" })).toBe("SST SR8 8%");
    const same = bilingual(createTranslator("en"), createTranslator("en"));
    expect(same("cart.total")).toBe("Total");
    expect(same("receipt.number", { number: "K1-0042" })).toBe("Receipt K1-0042");
  });
});

describe("matchLocale", () => {
  it("finds our language among the ones asked for", () => {
    expect(matchLocale(["ms-MY", "en"])).toBe("ms");
    expect(matchLocale(["zh-CN"])).toBe("zh-Hans");
    expect(matchLocale(["zh-Hant-TW"])).toBe("zh-Hans");
    expect(matchLocale(["fr", "EN-gb"])).toBe("en");
    expect(matchLocale(["fr"])).toBeUndefined();
  });

  it("reads Accept-Language by weight", () => {
    expect(acceptLanguageTags("en;q=0.5, zh-CN, ms;q=0.8, *")).toEqual(["zh-CN", "ms", "en"]);
    expect(acceptLanguageTags("fr;q=0")).toEqual([]);
    expect(acceptLanguageTags(undefined)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import * as files from "./fixtures.testkit";
import { context } from "./fixtures.testkit";
import { type FilePreview, planFile } from "./plan-file";

const preview = (text: string) => planFile(Buffer.from(text, "utf8"), {}, context());
/** Each row as name, price in sen, tax code, category, SKU, barcodes, price at sale. */
const rows = (plan: FilePreview) =>
  plan.rows.map((row) => [
    row.values.name,
    row.values.price,
    row.values.taxCode,
    row.values.category,
    row.values.sku,
    row.values.barcodes.join("|"),
    row.values.openPrice,
  ]);
const notes = (plan: FilePreview) => plan.notes.map((note) => note.key.split(".").at(-1));

describe("other systems' files (ADR 0038, product import)", () => {
  it("StoreHub: variants under a parent SKU, Variable price type, tax names, kitchen printer", () => {
    const plan = preview(files.STOREHUB);
    expect(plan.source).toEqual({ id: "storehub", detected: "storehub", evidence: "docs" });
    expect(plan.fileErrors).toEqual([]);
    expect(rows(plan)).toEqual([
      ["Kopi O", 220, "SR6", "Drinks", "KOPI-O", "", false],
      // "SR" isn't one of OpenKedai's codes: the shop's default, and the row says so.
      ["Latte (Regular)", 900, "NT", "Drinks", "LATTE-R", "", false],
      ["Latte (Large)", 1100, "NT", "Drinks", "LATTE-L", "", false],
      ["Consultation", 0, "NT", "Services", "CONSULT", "", true],
    ]);
    expect(plan.rows.map((row) => row.values.sendToKitchen)).toEqual([false, true, true, false]);
    expect(plan.rows[1]?.notes).toEqual([
      {
        column: "tax_code",
        key: "office.import.note.taxRow",
        params: { value: "SR", code: "NT" },
      },
    ]);
    expect(notes(plan)).toEqual(["parents", "variants", "taxDefault", "tax"]);
    expect(plan.rows[0]?.later).toEqual({ cost: 80, stock: null });
  });

  it("Loyverse: handles, per-store price and stock, empty price set at sale, tax columns", () => {
    const plan = preview(files.LOYVERSE);
    expect(plan.source.id).toBe("loyverse");
    expect(rows(plan)).toEqual([
      ["Teh Tarik (Regular)", 250, "SR6", "Drinks", "10001", "", false],
      ["Teh Tarik (Large)", 350, "SR6", "Drinks", "10002", "", false],
      ["Nasi Lemak", 0, "NT", "Food", "10003", "9556001234568", true],
    ]);
    expect(plan.later).toEqual(["Cost", "In stock [Kedai Contoh]"]);
    expect(plan.rows[2]?.later).toEqual({ cost: null, stock: "12" });
    expect(plan.ignored).toContain('Modifier - "Extra shot"');
    expect(notes(plan)).toEqual(["variants", "tax", "modifiers"]);
  });

  it("Square: variations, Variable price, category paths, archived items, tax columns", () => {
    const plan = preview(files.SQUARE);
    expect(plan.source.id).toBe("square");
    expect(rows(plan)).toEqual([
      ["Roti Canai", 180, "NT", "Breakfast", "RC-1", "", false],
      ["Iced Latte (Small)", 900, "SR8", "Drinks", "IL-S", "", false],
      ["Iced Latte (Large)", 1100, "SR8", "Drinks", "IL-L", "", false],
      ["Market fish", 0, "NT", null, "FISH", "", true],
    ]);
    expect(notes(plan)).toEqual(["inactive", "variants", "paths", "tax", "modifiers"]);
  });

  it("Shopify: rows by handle, picture-only rows, Default Title, prefixed barcodes, status", () => {
    const plan = preview(files.SHOPIFY);
    expect(plan.source.id).toBe("shopify");
    expect(rows(plan)).toEqual([
      ["Batik Shirt (S, Blue)", 5900, "NT", "Shirts", "BS-S", "4006381333931", false],
      ["Batik Shirt (M, Blue)", 5900, "NT", "Shirts", "BS-M", "", false],
      ["Kopi beans 1kg", 4500, "NT", "Coffee", "KB-1", "", false],
    ]);
    // Shopify's "Tax code" is its own tax service's code, never an SST code.
    expect(plan.ignored).toContain("Tax code");
    expect(notes(plan)).toEqual(["details", "inactive", "variants", "paths", "tax"]);
    const classic = preview(files.SHOPIFY_CLASSIC);
    expect(classic.source.id).toBe("shopify");
    expect(rows(classic)).toEqual([
      ["Songkok (22)", 4500, "NT", null, "SK-22", "", false],
      ["Songkok (23)", 4500, "NT", null, "SK-23", "", false],
    ]);
  });

  it("refuses the same barcode on two variant rows, as on any two rows", () => {
    const twice = files.SHOPIFY.replace(",BS-M,,", ",BS-M,4006381333931,");
    const plan = preview(twice);
    expect(plan.rows[1]?.errors.map((error) => error.key)).toEqual([
      "office.import.error.barcodeRepeated",
    ]);
    expect(plan.summary.error).toBe(1);
  });

  it("Lightspeed X-Series: handles, composite parts, inactive products, tax names", () => {
    const plan = preview(files.LIGHTSPEED_X);
    expect(plan.source.id).toBe("lightspeed-x");
    expect(rows(plan)).toEqual([
      ["Sambal 200g", 790, "NT", "Groceries", "SAMBAL-200", "", false],
      ["T-shirt (S)", 2900, "NT", "Apparel", "TS-S", "", false],
      ["T-shirt (M)", 2900, "NT", "Apparel", "TS-M", "", false],
      ["Gift box", 3000, "NT", "Gifts", "GIFT", "", false],
    ]);
    expect(notes(plan)).toEqual(["details", "inactive", "variants", "taxDefault", "tax"]);
  });

  it("Lightspeed R-Series: UPC and EAN columns, a price with a currency sign", () => {
    const plan = preview(files.LIGHTSPEED_R);
    expect(plan.source.id).toBe("lightspeed-r");
    expect(rows(plan)).toEqual([["Cap", 2500, "NT", "Apparel", "CAP-01", "0036000291452", false]]);
    expect(plan.rows[0]?.later).toEqual({ cost: 1000, stock: "3" });
  });

  it("Zettle: option rows, VAT rates that name one code, empty price entered at checkout", () => {
    const plan = preview(files.ZETTLE);
    expect(plan.source).toMatchObject({ id: "zettle", evidence: "docs" });
    expect(rows(plan)).toEqual([
      ["Cendol (Small)", 450, "SR6", "Desserts", "CD-S", "", false],
      ["Cendol (Large)", 600, "SR6", "Desserts", "CD-L", "", false],
      ["Custom cake", 0, "SR8", "Cakes", "CAKE", "", true],
    ]);
  });

  it("EasyStore: handles, Collection1, Enabled", () => {
    const plan = preview(files.EASYSTORE);
    expect(plan.source).toMatchObject({ id: "easystore", evidence: "docs" });
    expect(rows(plan)).toEqual([
      ["Kuih Raya Tin (Almond London)", 3500, "NT", "Kuih", "KR-AL", "", false],
      ["Kuih Raya Tin (Tart Nenas)", 3200, "NT", "Kuih", "KR-TN", "", false],
    ]);
  });

  it("iREAP: ;-separated with decimal commas, Description as the name, Tax as a rate", () => {
    const plan = preview(files.IREAP);
    expect(plan.source.id).toBe("ireap");
    expect(rows(plan)).toEqual([
      ["Teh O Ais", 250, "SR6", "Minuman", null, "", false],
      // 0% could be zero-rated, exempt or not taxable: the default, with a note.
      ["Kerepek", 300, "NT", "Snek", "SN-01", "", false],
    ]);
    expect(plan.rows.map((row) => row.later?.cost)).toEqual([100, 0]);
    expect(plan.rows[1]?.notes?.[0]?.key).toBe("office.import.note.taxRow");
  });

  it("WooCommerce: parent rows left out, variations take the parent's category", () => {
    const plan = preview(files.WOOCOMMERCE);
    expect(plan.source.id).toBe("woocommerce");
    expect(rows(plan)).toEqual([
      ["Kaftan - Red", 12000, "NT", "Kaftan", "KAFTAN-RED", "", false],
      ["Kaftan - Blue", 12000, "NT", "Kaftan", "KAFTAN-BLUE", "", false],
      ["Songkok", 4500, "NT", "Accessories", "SONGKOK", "", false],
    ]);
    expect(plan.ignored).toContain("Sale price");
    expect(notes(plan)).toEqual(["parents", "paths", "tax"]);
  });

  it("Odoo: Internal Reference, Sales Price, category paths with /", () => {
    const plan = preview(files.ODOO);
    expect(plan.source.id).toBe("odoo");
    expect(rows(plan)).toEqual([["Beras 5kg", 2190, "NT", "Groceries", "RICE-5", "", false]]);
  });
});

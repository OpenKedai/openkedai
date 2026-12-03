import type { CountryPack, NewProductDefaults } from "@openkedai/core";
import type { ProductColumn } from "./product-csv";
import type { Measure } from "./product-csv-measure";
import type { FileError } from "./product-csv-parse";

/** The product import's types (ADR 0038): the planner is in `product-csv.ts`. */

/** A product as the import compares it. */
export type ProductState = {
  id: string;
  name: string;
  price: number;
  taxCode: string;
  categoryId: string | null;
  sku: string | null;
  barcodes: string[];
  openPrice: boolean;
  serviceCharge: boolean;
  sendToKitchen: boolean;
  /** Sold by weight or length (ADR 0039); absent or null: by the piece. */
  unit?: Measure["unit"];
  tare?: number;
  scaleCode?: number | null;
  /** ADR 0040; absent is off / none. */
  trackStock?: boolean;
  lowStock?: number | null;
  parentId?: string | null;
  variantLabel?: string | null;
};

export type ImportContext = {
  pack: CountryPack;
  /** What a new product starts with on this outlet (`newProductDefaults`). */
  defaults: NewProductDefaults;
  /** Active products, with their active barcodes. */
  products: readonly ProductState[];
  /** Archived products: they count towards the cap, since the catalog sync carries them. */
  archivedCount: number;
  /** The outlet's barcode rows, archived ones included: the catalog sync carries them all. */
  barcodeRows: number;
  /** Active categories. */
  categories: readonly { id: string; name: string }[];
  /** On hand per product id, thousandths (ADR 0040); absent: none. */
  onHand?: ReadonlyMap<string, number>;
  /** Current cost per product id, sen (ADR 0040, hub only); absent: none. */
  costs?: ReadonlyMap<string, number>;
};

export type RowError = { column: string; key: string; params?: Record<string, string | number> };

export type RowValues = Measure &
  StockFields & {
    name: string;
    category: string | null;
    /** In sen; null only on a row with an error. */
    price: number | null;
    taxCode: string;
    sku: string | null;
    barcodes: string[];
    openPrice: boolean;
    serviceCharge: boolean;
    sendToKitchen: boolean;
  };

/** A product's stock settings as the import reads them (ADR 0040). */
export type StockFields = {
  trackStock: boolean;
  /** Thousandths, or null for none. */
  lowStock: number | null;
  /** The parent's product id, or `line:<n>` for a product the file creates; null for none. */
  parentId: string | null;
  variantLabel: string | null;
};

export type ImportRow = {
  line: number;
  action: "create" | "update" | "unchanged" | "error";
  productId?: string;
  values: RowValues;
  errors: RowError[];
  /** What reading another system's file did to this row (variants named, tax not taken…). */
  notes?: RowError[];
  later?: LaterValues;
  /**
   * Opening stock or a recount (ADR 0040): the level becomes `counted`, written as a
   * `stock.counted` event (source `import`) after the products are saved. Absent: unchanged.
   */
  stock?: { counted: number; expected: number };
  /** A new cost in sen (ADR 0040, kept on the hub only); absent: unchanged. */
  cost?: number;
};

export type ImportPlan = {
  fileErrors: FileError[];
  rows: ImportRow[];
  summary: {
    create: number;
    update: number;
    unchanged: number;
    error: number;
    newCategories: string[];
    /** Rows that set stock, and rows that set a cost (ADR 0040). */
    stock: number;
    cost: number;
  };
};

/**
 * A row of an import file as the planner reads it: each of OpenKedai's columns the file has
 * (an empty string for an empty cell; absent when no column is mapped to it), with any notes
 * made while reading it (another system's file, `import/prepare.ts`).
 */
export type SourceRow = {
  line: number;
  cells: Partial<Record<ProductColumn, string>>;
  notes?: RowError[];
  /** Cost and opening stock from another system's file (`import/prepare.ts`). */
  later?: LaterValues;
};

/**
 * Cost (in sen; null: empty or not an amount) and opening stock (the cell's text) from another
 * system's file (`import/prepare.ts`), taken up by the planner (ADR 0040).
 */
export type LaterValues = { cost?: number | null; stock?: string | null };

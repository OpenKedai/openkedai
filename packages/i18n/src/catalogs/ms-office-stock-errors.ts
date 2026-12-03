import type { enOfficeStockErrors } from "./en-office-stock-errors";

/** Malay messages for the rows of a stock take file; keys match `enOfficeStockErrors`. */
export const msOfficeStockErrors: Record<keyof typeof enOfficeStockErrors, string> = {
  "office.stock.error.noProduct": "Tiada item dengan id, SKU atau kod bar ini.",
  "office.stock.error.ambiguous": "{count} item mempunyai SKU atau kod bar ini: berikan id.",
  "office.stock.error.counted":
    '"{value}" bukan kiraan: nombor sifar atau lebih dalam unit item, seperti 12 atau 0.500.',
  "office.stock.error.duplicate": "Baris {line} mengira item yang sama.",
  "office.stock.error.untracked": "{product} tidak menjejak stok: hidupkannya dahulu.",
  "office.stock.error.variantParent": "{product} mempunyai varian: kira setiap varian.",
};

import type { enOfficeStockErrors } from "./en-office-stock-errors";

/** Simplified Chinese messages for the rows of a stock take file; match `enOfficeStockErrors`. */
export const zhOfficeStockErrors: Record<keyof typeof enOfficeStockErrors, string> = {
  "office.stock.error.noProduct": "没有商品使用此 id、SKU 或条码。",
  "office.stock.error.ambiguous": "{count} 件商品使用此 SKU 或条码：请改填 id。",
  "office.stock.error.counted":
    "“{value}”不是盘点数量：请以商品的单位填写零或以上的数字，例如 12 或 0.500。",
  "office.stock.error.duplicate": "第 {line} 行盘点的是同一件商品。",
  "office.stock.error.untracked": "{product} 未开启库存跟踪：请先开启。",
  "office.stock.error.variantParent": "{product} 带有规格：请逐个盘点各规格。",
};

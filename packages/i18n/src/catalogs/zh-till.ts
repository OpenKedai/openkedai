import type { TillKey, TillServerKey } from "./en-till";

/** Simplified Chinese messages for receipt codes, labels, quantity and the price check; match `enTill`. */
export const zhTill: Record<TillKey, string> = {
  "product.barcode.invalid.reserved": "{code} 是收据的条码，不是商品的。",
  "product.barcode.generate": "生成",
  "product.barcode.noSegment": "这台设备不能生成条码。请在后台生成。",
  "office.barcode.reason.reserved": "这是收据的条码，不是商品的。",

  "receiptScan.missing": "{date} 的收据 {number} 不在这台收银机上。",
  "receiptScan.elsewhere": "这张收据在收银机 {device} 付款。两台收银机同步后，请再扫描一次。",
  "receiptScan.notThisShop": "这不是本店的销售，或是在重新设置过的收银机上付款的。",
  "receiptScan.syncNow": "立即同步",

  "orders.searchReceipt": "收据号码",
  "orders.searchHint": "输入号码，例如 0042 或 T2-0042，或扫描收据。",
  "orders.searchNone": "过去 {days} 天内没有收据 {query}。",
  "orders.scanReceipt": "扫描收据",

  "printers.barcode": "条码",
  "printers.barcode.image": "以图片打印（所有打印机）",
  "printers.barcode.native": "打印机自带（更清晰，但不是每台打印机都有）",
  "printers.receiptBarcode": "收据上印条码",
  "printers.receiptBarcodeHint": "以后扫描它，就能找到这笔销售来退款或重印。",

  "register.qty": "数量",
  "register.qtyNext": "下一件 × {quantity}",
  "register.qtyClear": "取消数量",
  "register.qtyTooMany": "一次最多 999。",
  "register.qtyWhole": "请输入整数。",
  "register.qtySet": "确定",
  "register.qtyWeighed": "{name} 按重量出售，不能使用输入的数量。请不带数量再扫描或点选一次。",

  "priceCheck.button": "查价",
  "priceCheck.on": "查价中：扫描或点选只显示价格，不会加入订单。",
  "priceCheck.done": "完成",
  "priceCheck.inclTax": "含 {code} {rate}",
  "priceCheck.plusTax": "{price}，未含 {code} {rate}",
  "priceCheck.noTax": "无税",
  "priceCheck.add": "加入订单",
  "priceCheck.add.quantity": "加入 {quantity} 件",

  "labels.title": "打印标签",
  "labels.item": "单个商品",
  "labels.category": "一个类别",
  "labels.changed": "上次打印后有变动的",
  "labels.changedSince": "{time} 以来有 {count} 个商品变动",
  "labels.neverPrinted": "这台设备还没打印过标签：全部 {count} 个商品。",
  "labels.copies": "份数",
  "labels.printer": "打印机",
  "labels.noPrinter": "请先在 设置 → 打印机 添加收据打印机。",
  "labels.noCode": "{count} 个没有条码的商品，标签上不印条码。",
  "labels.generate": "为它们生成条码",
  "labels.print": "打印 {count} 张标签",
  "labels.job": "标签（{count}）",
  "labels.queued": "已发送到打印机。",

  "register.qtyTitle": "下一件商品的数量",
  "register.qtyDelete": "删除",
  "priceCheck.sku": "SKU {sku}",
  "priceCheck.barcodes": "条码 {codes}",
  "priceCheck.label": "这张标签：{value}",
  "priceCheck.stock": "库存：{quantity}",
  "labels.printLabel": "打印标签",
  "labels.pickItem": "搜索商品或扫描其条码。",
  "labels.nothing": "没有要打印的商品。",
  "labels.generated": "已为 {count} 个商品生成条码。",
  "labels.printerSettings": "打印机",
  "settings.display.expires": "此配对码在 {time} 前有效。",
  "settings.display.newCode": "新配对码",
  "settings.display.connected": "正在跟随这台收银机",

  "settings.display.learnMore": "了解顾客显示屏",

  "label.taxIncluded": "含 SST",
  "label.perUnit": "{price} / {unit}",
};

export const zhTillServer: Record<TillServerKey, string> = {
  "server.menu.barcodeReserved": "收据的条码不能作为商品条码。",
};

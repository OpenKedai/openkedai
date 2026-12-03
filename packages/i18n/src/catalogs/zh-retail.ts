import type { RetailKey } from "./en";
import { zhPosScanner } from "./zh-pos-scanner";
import { zhWeighed } from "./zh-weighed";

/** Simplified Chinese messages for the retail register (ADR 0038): the same keys as `enRetail`. */
export const zhRetail: Record<RetailKey, string> = {
  ...zhPosScanner,
  ...zhWeighed,
  "register.mode.title": "收银台类型",
  "register.mode.intro":
    "零售收银台按条码、SKU 或名称查找商品，不设桌号。在这里新增的商品默认不送厨房、不收服务费。",
  "register.mode.restaurant": "餐厅或茶室",
  "register.mode.retail": "零售店",
  "register.mode.outlet": "与店铺相同",
  "register.mode.device": "本设备",
  "register.mode.deviceHint": "适合同一处既有茶室柜台又有零售收银台的店铺。",

  "settings.openPriceRole": "谁可以在收银台输入价格",
  "settings.openPriceRole.cashier": "收银员及以上",
  "settings.openPriceRole.manager": "经理及以上",
  "settings.openPriceRole.owner": "仅限店主",

  "setup.kind": "您卖什么？",
  "setup.kind.restaurant": "餐饮",
  "setup.kind.retail": "零售商品",
  "setup.sampleGoods": "使用几件示例商品开始",

  "product.sku": "SKU",
  "product.barcodes": "条码",
  "product.addBarcode": "添加",
  "product.barcodePlaceholder": "输入或扫描条码",
  "product.removeBarcode": "移除条码 {code}",
  "product.openPrice": "售卖时定价",
  "product.openPriceHint": "每次卖出这件商品时，收银台都会询问价格。",
  "product.suggestedPrice": "建议价格（RM）",
  "product.barcode.invalid.empty": "请输入条码。",
  "product.barcode.invalid.tooLong": "条码最多 48 个字符。",
  "product.barcode.invalid.characters": "条码只能使用英文字母、数字和符号。",
  "product.barcode.invalid.checkDigit": "{code} 的最后一位校验码不符，请检查号码。",
  "product.barcode.taken": "条码 {code} 已属于 {product}。",
  "product.sku.taken": "SKU {code} 已属于 {product}。",
  "product.skuShort": "SKU {sku}",

  "menu.codeConflicts": "被另一台设备占用的条码",
  "menu.codeConflict": "条码 {code} 已在另一台设备上分配给 {product}。",
  "menu.codeConflictsHint":
    "另一台设备先把这些条码分配给了其他商品。请检查这些商品，需要时换上新的条码。",
  "menu.codeConflictsClear": "知道了",

  "hub.catalogApply": "菜单：{count} 件商品，上次更新用时 {seconds} 秒",

  "register.search": "搜索",
  "register.searchOrScan": "搜索或扫描",
  "register.searchClear": "清除搜索",
  "register.noResults": "没有与“{query}”相符的商品。",
  "register.scan": "扫描",
  "register.scanStop": "停止扫描",
  "register.scanHint": "将摄像头对准条码。",
  "register.unknownCode": "没有条码为 {code} 的商品。",
  "register.invalidCode": "{code} 不是任何商品的条码或 SKU。",
  "register.addWithCode": "添加商品",
  "register.customAmount": "自定金额",
  "register.customAmountName": "说明（选填）",
  "register.enterPrice": "输入价格",
  "register.addPrice": "加入 {amount}",
  "register.priceRequired": "请输入大于零的价格，例如 3.50。",
  "register.priceTooHigh": "收银台输入的价格最多为 {amount}。",
  "register.priceNotAllowed": "您不能在收银台输入价格。请找经理或老板。",
  "register.cameraDenied": "请在本设备的设置中允许使用摄像头，以扫描条码。",

  "print.customAmount": "自定金额",
};

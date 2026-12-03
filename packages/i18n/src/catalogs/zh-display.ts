import type { DisplayKey, DisplayServerKey } from "./en-display";

/** Simplified Chinese messages for the customer display; keys and placeholders match `enDisplay`. */
export const zhDisplay: Record<DisplayKey, string> = {
  "display.title": "顾客显示屏",
  "display.welcome": "欢迎光临",
  "display.subtotal": "小计",
  "display.discount": "折扣",
  "display.serviceCharge": "服务费 {rate}",
  "display.tax": "{code} {rate}",
  "display.includesTax": "含 {code} {amount}",
  "display.total": "总计",
  "display.due": "应付",
  "display.part": "第 {number} 部分，共 {count} 部分",
  "display.tendered": "现金",
  "display.change": "找零",
  "display.payOnReader": "请在刷卡机上付款",
  "display.scanQr": "请用银行应用扫描",
  "display.enterAmount": "输入 {amount}",
  "display.thanks": "谢谢！",
  "display.paid": "已付 {amount}",
  "display.moreLines": "还有 {count} 件商品",
  "display.offline": "未连接到店里的主机",
  "display.pairTitle": "配对这个显示屏",
  "display.pairHint":
    "在它要跟随的收银机上打开 设置 → 顾客显示屏 → 配对显示屏，或在后台打开 设备，然后输入配对码。",
  "display.code": "配对码",
  "display.name": "名称",
  "display.defaultName": "顾客显示屏",
  "display.pair": "配对",
  "display.removed": "这个显示屏已被移除。请重新配对后使用。",
  "display.updating": "主机已更新，正在重新加载…",
  "display.unpair": "取消配对",
  "display.fullScreen": "全屏",
  "display.language": "语言",
  "display.connecting": "正在连接店里的主机…",
  "display.pairFailed": "这个配对码无效。请检查，或重新生成一个。",
  "display.staffMenu": "显示屏菜单",
  "display.unpairConfirm": "要取消配对这个显示屏吗？之后需要从收银机或后台获取新的配对码。",

  "settings.display": "顾客显示屏",
  "settings.display.intro": "面向顾客的屏幕会在你输入时显示这台收银机的订单。",
  "settings.display.pair": "配对显示屏",
  "settings.display.open": "在显示屏上打开 {address}，然后输入配对码。",
  "settings.display.none": "没有显示屏跟随这台收银机。",
  "settings.display.needsHub": "顾客显示屏需要主机。",
  "settings.display.remove": "移除",

  "office.display.add": "添加顾客显示屏",
  "office.display.chooseTill": "要跟随哪台收银机？",
  "office.display.kind": "顾客显示屏 · 显示 {till}",
  "office.display.steps":
    "在显示屏的浏览器中打开下面的地址，或用它扫描二维码，然后输入配对码。之后它会向顾客显示所选收银机的订单。",
  "office.display.address": "在显示屏上打开的地址",
  "office.display.noTills": "请先配对一台收银机：顾客显示屏跟随一台收银机。",
};

export const zhDisplayServer: Record<DisplayServerKey, string> = {
  "server.display.notADisplay": "这不是顾客显示屏的密钥。",
  "server.display.noSuchRegister": "这台收银机不在本店。",
};

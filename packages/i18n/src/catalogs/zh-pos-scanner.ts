/** Simplified Chinese messages for keyboard barcode scanners; keys and placeholders match `enPosScanner`. */
import type { PosScannerKey } from "./en-pos-scanner";

export const zhPosScanner: Record<PosScannerKey, string> = {
  "settings.scanner": "扫描枪",
  "scanner.intro":
    "像键盘一样输入的条码扫描枪（USB 或蓝牙）无需选择任何内容即可在收银台添加商品。大多数扫描枪接上即可使用。",
  "scanner.enabled": "使用键盘式扫描枪",
  "scanner.terminator": "每个条码的结尾键",
  "scanner.terminator.enter": "Enter",
  "scanner.terminator.tab": "Tab",
  "scanner.terminator.none": "无",
  "scanner.speed": "按键间隔",
  "scanner.speed.value": "{ms} 毫秒",
  "scanner.speedHint": "如果扫描的条码进入了搜索栏而没有添加商品（部分蓝牙扫描枪），请调高。",
  "scanner.prefix": "删除条码前的字符",
  "scanner.suffix": "删除条码后的字符",
  "scanner.affixHint": "仅在扫描枪于每个条码前后添加字符时填写。",
  "scanner.test": "测试扫描枪",
  "scanner.testHint": "请在未选择任何输入框时扫描一个条码。",
  "scanner.waiting": "尚未扫描。",
  "scanner.lastScan": "读取：{code}",
  "scanner.lastTyped": "键盘输入，非扫描：{text}",
  "scanner.lastDropped": "未收到结尾键，已中断：{text}",
  "scanner.timing": "{keys} 个按键，用时 {ms} 毫秒，最长间隔 {gap} 毫秒",
  "scanner.unavailable": "此版本的应用无法读取键盘式扫描枪，请更新应用后使用。",
};

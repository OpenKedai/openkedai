import type { TillKey, TillServerKey } from "./en-till";

/** Malay messages for receipt codes, labels, quantity and the price check; match `enTill`. */
export const msTill: Record<TillKey, string> = {
  "product.barcode.invalid.reserved": "{code} ialah kod resit, bukan kod item.",
  "product.barcode.generate": "Jana",
  "product.barcode.noSegment":
    "Peranti ini tidak boleh membuat kod bar. Buat kod bar di pejabat belakang.",
  "office.barcode.reason.reserved": "Ini kod resit, bukan kod item.",

  "receiptScan.missing": "Resit {number} bertarikh {date} tiada di kaunter ini.",
  "receiptScan.elsewhere":
    "Resit ini dibayar di kaunter {device}. Selepas kedua-dua kaunter disegerakkan, imbas semula.",
  "receiptScan.notThisShop":
    "Ini bukan jualan kedai ini, atau ia dibayar di kaunter yang telah disediakan semula.",
  "receiptScan.syncNow": "Segerak sekarang",

  "orders.searchReceipt": "Nombor resit",
  "orders.searchHint": "Taip nombornya, seperti 0042 atau T2-0042, atau imbas resit.",
  "orders.searchNone": "Tiada resit {query} dalam {days} hari lalu.",
  "orders.scanReceipt": "Imbas resit",

  "printers.barcode": "Kod bar",
  "printers.barcode.image": "Sebagai imej (semua pencetak)",
  "printers.barcode.native": "Bawaan pencetak (lebih tajam, bukan pada semua pencetak)",
  "printers.receiptBarcode": "Kod bar pada resit",
  "printers.receiptBarcodeHint":
    "Imbas kemudian untuk mencari jualan bagi bayaran balik atau cetak semula.",

  "register.qty": "Kuantiti",
  "register.qtyNext": "Item seterusnya × {quantity}",
  "register.qtyClear": "Batal kuantiti",
  "register.qtyTooMany": "Paling banyak 999 sekali gus.",
  "register.qtyWhole": "Masukkan nombor bulat.",
  "register.qtySet": "Tetapkan",
  "register.qtyWeighed":
    "{name} dijual mengikut berat, jadi kuantiti yang ditaip tidak boleh digunakan. Imbas atau ketik sekali lagi tanpanya.",

  "priceCheck.button": "Semak harga",
  "priceCheck.on": "Semak harga: imbasan dan ketikan menunjukkan harga tanpa menambah apa-apa.",
  "priceCheck.done": "Selesai",
  "priceCheck.inclTax": "Termasuk {code} {rate}",
  "priceCheck.plusTax": "{price} sebelum {code} {rate}",
  "priceCheck.noTax": "Tiada cukai",
  "priceCheck.add": "Tambah ke pesanan",
  "priceCheck.add.quantity": "Tambah {quantity}",

  "labels.title": "Cetak label",
  "labels.item": "Satu item",
  "labels.category": "Satu kategori",
  "labels.changed": "Berubah sejak cetakan terakhir",
  "labels.changedSince": "{count} item berubah sejak {time}",
  "labels.neverPrinted": "Belum ada label dicetak di peranti ini: semua {count} item.",
  "labels.copies": "Salinan",
  "labels.printer": "Pencetak",
  "labels.noPrinter": "Tambah pencetak resit di Tetapan → Pencetak dahulu.",
  "labels.noCode": "{count} tanpa kod bar dicetak tanpa bar.",
  "labels.generate": "Beri kod bar",
  "labels.print": "Cetak {count} label",
  "labels.job": "Label ({count})",
  "labels.queued": "Dihantar ke pencetak.",

  "register.qtyTitle": "Kuantiti item seterusnya",
  "register.qtyDelete": "Padam",
  "priceCheck.sku": "SKU {sku}",
  "priceCheck.barcodes": "Kod bar {codes}",
  "priceCheck.label": "Label ini: {value}",
  "priceCheck.stock": "Dalam stok: {quantity}",
  "labels.printLabel": "Cetak label",
  "labels.pickItem": "Cari item atau imbas kod barnya.",
  "labels.nothing": "Tiada item untuk dicetak.",
  "labels.generated": "{count} item diberi kod bar.",
  "labels.printerSettings": "Pencetak",
  "settings.display.expires": "Kod ini sah hingga {time}.",
  "settings.display.newCode": "Kod baharu",
  "settings.display.connected": "Mengikut kaunter ini",

  "settings.display.learnMore": "Baca tentang paparan pelanggan",

  "label.taxIncluded": "Termasuk SST",
  "label.perUnit": "{price} / {unit}",
};

export const msTillServer: Record<TillServerKey, string> = {
  "server.menu.barcodeReserved": "Kod resit tidak boleh menjadi kod bar item.",
};

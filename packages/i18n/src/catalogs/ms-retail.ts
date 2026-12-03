import type { RetailKey } from "./en";
import { msPosScanner } from "./ms-pos-scanner";
import { msWeighed } from "./ms-weighed";

/** Malay messages for the retail register (ADR 0038): the same keys as `enRetail`. */
export const msRetail: Record<RetailKey, string> = {
  ...msPosScanner,
  ...msWeighed,
  "register.mode.title": "Jenis kaunter",
  "register.mode.intro":
    "Kaunter kedai mencari item melalui kod bar, SKU atau nama, dan tiada meja. Item baharu di situ tidak ke dapur dan tiada caj perkhidmatan.",
  "register.mode.restaurant": "Restoran atau kafe",
  "register.mode.retail": "Kedai",
  "register.mode.outlet": "Sama seperti kedai",
  "register.mode.device": "Peranti ini",
  "register.mode.deviceHint": "Untuk kaunter kafe dan kaunter kedai di satu tempat.",

  "settings.openPriceRole": "Siapa boleh memasukkan harga di kaunter",
  "settings.openPriceRole.cashier": "Juruwang ke atas",
  "settings.openPriceRole.manager": "Pengurus ke atas",
  "settings.openPriceRole.owner": "Pemilik sahaja",

  "setup.kind": "Apa yang anda jual?",
  "setup.kind.restaurant": "Makanan dan minuman",
  "setup.kind.retail": "Barangan di kedai",
  "setup.sampleGoods": "Mulakan dengan beberapa contoh barangan",

  "product.sku": "SKU",
  "product.barcodes": "Kod bar",
  "product.addBarcode": "Tambah",
  "product.barcodePlaceholder": "Taip atau imbas kod",
  "product.removeBarcode": "Buang kod bar {code}",
  "product.openPrice": "Harga semasa jualan",
  "product.openPriceHint": "Kaunter meminta harga setiap kali item ini dijual.",
  "product.suggestedPrice": "Harga cadangan (RM)",
  "product.barcode.invalid.empty": "Masukkan kod.",
  "product.barcode.invalid.tooLong": "Kod paling panjang 48 aksara.",
  "product.barcode.invalid.characters": "Kod hanya menggunakan huruf Inggeris, digit dan simbol.",
  "product.barcode.invalid.checkDigit": "Digit terakhir {code} tidak sepadan. Semak nombornya.",
  "product.barcode.taken": "Kod bar {code} sudah digunakan untuk {product}.",
  "product.sku.taken": "SKU {code} sudah digunakan untuk {product}.",
  "product.skuShort": "SKU {sku}",

  "menu.codeConflicts": "Kod bar diambil di peranti lain",
  "menu.codeConflict": "Kod bar {code} diberikan kepada {product} di peranti lain.",
  "menu.codeConflictsHint":
    "Peranti lain memberikan kod ini kepada item lain terlebih dahulu. Semak item tersebut dan berikan kod baharu jika perlu.",
  "menu.codeConflictsClear": "Faham",

  "hub.catalogApply": "Menu: {count} item, kemas kini terakhir mengambil {seconds} s",

  "register.search": "Cari",
  "register.searchOrScan": "Cari atau imbas",
  "register.searchClear": "Kosongkan carian",
  "register.noResults": "Tiada yang sepadan dengan “{query}”.",
  "register.scan": "Imbas",
  "register.scanStop": "Berhenti imbas",
  "register.scanHint": "Halakan kamera ke kod bar.",
  "register.unknownCode": "Tiada item dengan kod bar {code}.",
  "register.invalidCode": "{code} bukan kod bar atau SKU mana-mana item.",
  "register.addWithCode": "Tambah item",
  "register.customAmount": "Amaun tersuai",
  "register.customAmountName": "Keterangan (pilihan)",
  "register.enterPrice": "Masukkan harga",
  "register.addPrice": "Tambah {amount}",
  "register.priceRequired": "Masukkan harga lebih daripada sifar, contohnya 3.50.",
  "register.priceTooHigh": "Harga di kaunter paling tinggi {amount}.",
  "register.priceNotAllowed":
    "Anda tidak boleh memasukkan harga di kaunter. Minta bantuan pengurus atau pemilik.",
  "register.cameraDenied": "Benarkan kamera dalam tetapan peranti ini untuk mengimbas kod bar.",

  "print.customAmount": "Amaun tersuai",
};

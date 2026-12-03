/** Malay back office messages for selling goods; keys and placeholders match `enOfficeRetail`. */
import type { OfficeRetailKey } from "./en-office-retail";
import { msOfficeImport } from "./ms-office-import";
import { msOfficeStockErrors } from "./ms-office-stock-errors";

export const msOfficeRetail: Record<OfficeRetailKey, string> = {
  "office.menu.sku": "SKU",
  "office.menu.skuHint": "Kod anda sendiri untuk item ini, sehingga 40 aksara.",
  "office.menu.barcodes": "Kod bar",
  "office.menu.barcodesHint":
    "Taip atau imbas kod bar, kemudian tekan Enter. Satu item boleh ada beberapa.",
  "office.menu.addBarcode": "Tambah",
  "office.menu.removeBarcode": "Buang kod bar {code}",
  "office.menu.barcodeAdded": "{code} sudah ada pada item ini.",
  "office.menu.openPrice": "Harga semasa jualan",
  "office.menu.openPriceHint": "Kaunter meminta harga setiap kali item ini dijual.",
  "office.menu.suggestedPrice": "Harga cadangan",
  "office.menu.suggestedPriceHint": "Pilihan.",
  "office.menu.searchPlaceholder": "Nama, SKU atau kod bar",
  "office.menu.showingFirst":
    "Memaparkan {shown} item pertama daripada {total}. Cari untuk menemui yang lain.",
  "office.menu.duplicateSku": "SKU sama dengan item lain",
  "office.menu.duplicateSkus":
    "Beberapa item berkongsi SKU: {skus}. Beri setiap item SKU sendiri supaya import dan kaunter menemui item yang betul.",
  "office.barcode.invalid": "{code} bukan kod bar yang sah. {reason}",
  "office.barcode.reason.empty": "Ia kosong.",
  "office.barcode.reason.tooLong": "Ia melebihi 48 aksara.",
  "office.barcode.reason.characters": "Ia mengandungi aksara yang tidak boleh ada dalam kod bar.",
  "office.barcode.reason.checkDigit":
    "Digit terakhir (digit semak) tidak sepadan: semak semula nombornya.",

  "office.import.button": "Import",
  "office.export.products": "Eksport",
  "office.import.title": "Import item",
  "office.import.intro":
    "Tambah atau kemas kini banyak item sekali gus daripada fail: fail CSV atau Excel anda sendiri, eksport ofis ini, atau eksport produk daripada sistem POS atau kedai dalam talian lain. Tiada apa-apa disimpan sehingga anda menyemak pratonton.",
  "office.import.columns":
    "Lajur: {columns}. Hanya name diperlukan. Baris yang id atau SKUnya sepadan dengan item akan mengemas kini item itu; baris lain menambah item baharu. Sel kosong mengekalkan nilai sedia ada.",
  "office.import.exportFirst":
    "Untuk bermula daripada menu anda, eksport menu, ubah, kemudian import semula.",
  "office.import.choose": "Pilih fail",
  "office.import.another": "Pilih fail lain",
  "office.import.checking": "Menyemak {file}…",
  "office.import.file": "Fail: {file}",
  "office.import.counts.create": "{count} baharu",
  "office.import.counts.update": "{count} dikemas kini",
  "office.import.counts.unchanged": "{count} tidak berubah",
  "office.import.counts.error": "{count} ada ralat",
  "office.import.newCategories": "Kategori baharu ({count}): {names}",
  "office.import.fileProblem": "Fail ini tidak boleh diimport.",
  "office.import.line": "Baris",
  "office.import.action": "Tindakan",
  "office.import.action.create": "Baharu",
  "office.import.action.update": "Kemas kini",
  "office.import.action.unchanged": "Tidak berubah",
  "office.import.action.error": "Ralat",
  "office.import.problems": "Masalah",
  "office.import.onlyErrors": "Baris yang ada ralat sahaja",
  "office.import.showing": "Baris {from}–{to} daripada {total}",
  "office.import.previous": "Sebelumnya",
  "office.import.next": "Seterusnya",
  "office.import.fixFirst":
    "Betulkan baris yang ada ralat dalam fail anda, simpan sebagai CSV, kemudian pilih semula.",
  "office.import.nothing": "Setiap baris sudah sama dengan menu: tiada apa-apa untuk diimport.",
  "office.import.commit": "Import {count} item",
  "office.import.commitOne": "Import 1 item",
  "office.import.importing": "Mengimport…",
  "office.import.done":
    "Diimport: {created} baharu, {updated} dikemas kini, {unchanged} tidak berubah.",
  "office.import.doneCategories": "Kategori baharu: {count}.",
  "office.import.recheck": "Semak fail semula",
  "office.import.backToMenu": "Kembali ke menu",
  "office.import.error.encoding":
    'Teks fail ini tidak boleh dibaca dengan pengekodan yang dipilih. Pilih pengekodan lain di atas, atau dalam Excel simpan sebagai "CSV UTF-8 (Comma delimited)"; dalam Google Sheets, muat turun sebagai CSV.',
  "office.import.error.header": "Fail ini tiada baris. Baris pertama menamakan lajur.",
  "office.import.error.quote": "Tanda petikan yang dibuka pada baris {line} tidak pernah ditutup.",
  "office.import.error.column": 'Lajur "{column}" tidak dikenali, atau tiada (name diperlukan).',
  "office.import.error.tooMany":
    "Terlalu banyak item: sehingga {max} baris dalam satu fail, dan sehingga {max} item dalam kedai, termasuk yang dipadam.",
  "office.import.error.columnTwice": 'Lajur "{column}" ada lebih daripada sekali dalam fail.',
  "office.import.error.tooManyBarcodes":
    "Terlalu banyak kod bar: sehingga {max} dalam kedai, termasuk yang telah dibuang.",
  "office.import.error.barcodeCount": "Sehingga {max} kod bar bagi setiap item.",
  "office.import.error.id": "Tiada item dengan id {id}.",
  "office.import.error.name": "Beri nama sehingga {max} aksara.",
  "office.import.error.price":
    'Harga "{value}" tidak sah: tulis seperti 12.90. Item baharu perlu harga kecuali harganya ditetapkan semasa jualan.',
  "office.import.error.taxCode": '"{code}" bukan salah satu kod cukai kedai.',
  "office.import.error.category": "Nama kategori sehingga {max} aksara.",
  "office.import.error.sku": "SKU sehingga {max} aksara.",
  "office.import.error.skuAmbiguous":
    "{count} item mempunyai SKU {sku}: beri setiap satu SKU sendiri dahulu, atau gunakan lajur id.",
  "office.import.error.skuTaken": "SKU {sku} sudah digunakan untuk {product}.",
  "office.import.error.skuRepeated": "SKU {sku} juga ada pada baris {line}.",
  "office.import.error.barcode": "{code} bukan kod bar yang sah. {reason}",
  "office.import.error.excel":
    '"{code}": Excel telah menukar kod bar ini kepada nombor yang dibundarkan. Format lajur sebagai Text, kemudian taip atau tampal kod semula.',
  "office.import.error.barcodeTaken": "Kod bar {code} sudah digunakan untuk {product}.",
  "office.import.error.barcodeRepeated": "Kod bar {code} juga ada pada baris {line}.",
  "office.import.error.boolean": '"{value}" bukan yes atau no.',
  "office.import.error.duplicateRow": "Baris {line} adalah tentang item yang sama.",
  "office.import.error.unit":
    '"{value}" bukan unit: biarkan kosong, atau tulis each, kg, l atau m.',
  "office.import.error.tare": '"{value}" bukan tara: tulis dalam unit item, seperti 0.015.',
  "office.import.error.scaleCode": '"{value}" bukan kod penimbang: nombor dari 1 hingga {max}.',
  "office.import.error.scaleCodeTaken": "Kod penimbang {code} sudah digunakan untuk {product}.",
  "office.import.error.measuredOpenPrice":
    "Item yang dijual mengikut berat atau panjang tidak boleh diberi harga semasa jualan.",
  "office.import.error.stockUntracked":
    "Stok diberi tetapi item ini tidak menjejak stok: tulis yes dalam track_stock.",
  "office.import.error.parent":
    '"{value}" tidak boleh menjadi induk item ini: berikan id atau SKU item yang bukan varian dan tiada varian sendiri.',
  "office.import.error.variantLabel": "Label varian sehingga {max} aksara.",
  "office.import.error.lowStock":
    '"{value}" bukan paras stok rendah: nombor sifar atau lebih dalam unit item, atau none.',
  "office.import.error.stock":
    '"{value}" bukan stok sedia ada: nombor sifar atau lebih dalam unit item, seperti 12 atau 0.500.',
  "office.import.error.cost": '"{value}" bukan kos: tulis amaun seperti 4.50.',
  ...msOfficeStockErrors,

  "office.settings.register": "Kaunter",
  "office.settings.registerMode": "Jenis kaunter",
  "office.settings.registerMode.restaurant": "Restoran atau kafe",
  "office.settings.registerMode.retail": "Kedai",
  "office.settings.registerModeHint":
    "Kaunter kedai mencari item melalui kod bar atau carian, tanpa meja atau jenis pesanan, dan item baharu bermula tanpa caj perkhidmatan atau tiket dapur. Setiap peranti boleh memilih lain dalam Tetapannya sendiri.",
  "office.settings.openPriceRole": "Siapa boleh memasukkan harga di kaunter",
  "office.settings.openPriceRole.cashier": "Juruwang ke atas",
  "office.settings.openPriceRole.manager": "Pengurus ke atas",
  "office.settings.openPriceRole.owner": "Pemilik sahaja",
  "office.settings.openPriceRoleHint": "Untuk item dengan harga semasa jualan dan amaun tersuai.",
  ...msOfficeImport,
};

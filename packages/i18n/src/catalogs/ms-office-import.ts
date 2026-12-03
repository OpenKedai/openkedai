import type { enOfficeImport } from "./en-office-import";

/** Mesej ofis dalam Bahasa Melayu untuk mengimport fail sistem lain (ADR 0038). */
export const msOfficeImport: Record<keyof typeof enOfficeImport, string> = {
  "office.import.source": "Dari mana fail ini?",
  "office.import.source.openkedai": "OpenKedai (eksport ofis ini)",
  "office.import.source.other": "Fail lain",
  "office.import.source.detected": "Dikenal pasti daripada lajurnya sebagai {name}.",
  "office.import.source.notDetected":
    "Tidak dikenal pasti sebagai fail sistem yang diketahui: semak isi setiap lajur.",
  "office.import.source.docs":
    "Berdasarkan format yang diterbitkan oleh {name}, belum dicuba dengan eksport sebenar: semak pratonton.",
  "office.import.encoding": "Pengekodan teks",
  "office.import.encoding.utf-8": "UTF-8",
  "office.import.encoding.utf-16le": "UTF-16 (teks Unicode Excel)",
  "office.import.encoding.utf-16be": "UTF-16 big-endian",
  "office.import.encoding.gb18030": "Cina Ringkas (GBK)",
  "office.import.encoding.big5": "Cina Tradisional (Big5)",
  "office.import.encoding.windows-1252": "Barat (Windows-1252)",
  "office.import.excelFile": "Fail Excel: helaian pertama dibaca.",
  "office.import.mapping": "Lajur",
  "office.import.mappingHint":
    "Isi setiap lajur dalam fail. Ubah satu dan pratonton di bawah disemak semula.",
  "office.import.showMapping": "Tunjukkan lajur",
  "office.import.hideMapping": "Sembunyikan lajur",
  "office.import.columnName": "Lajur dalam fail",
  "office.import.example": "Baris pertama",
  "office.import.importAs": "Import sebagai",
  "office.import.field.none": "Jangan import",
  "office.import.field.id": "id OpenKedai",
  "office.import.field.name": "Nama",
  "office.import.field.variant": "Pilihan (varian)",
  "office.import.field.group": "Baris satu produk (handle)",
  "office.import.field.category": "Kategori",
  "office.import.field.price": "Harga",
  "office.import.field.open_price": "Harga semasa jualan (ya atau tidak)",
  "office.import.field.tax_code": "Kod cukai",
  "office.import.field.tax_rate": "Kadar cukai (%)",
  "office.import.field.tax_flag": "Cukai ini dikenakan (ya atau tidak)",
  "office.import.field.sku": "SKU",
  "office.import.field.barcodes": "Kod bar",
  "office.import.field.service_charge": "Caj perkhidmatan (ya atau tidak)",
  "office.import.field.send_to_kitchen": "Hantar ke dapur (ya atau tidak)",
  "office.import.field.unit": "Dijual mengikut (kg, l, m atau each)",
  "office.import.field.sold_by_weight": "Dijual ikut berat (ya: sekilogram)",
  "office.import.field.tare": "Tara (dalam unit item)",
  "office.import.field.scale_code": "Kod penimbang",
  "office.import.field.active": "Dijual (ya atau tidak)",
  "office.import.field.archived": "Diarkibkan (ya atau tidak)",
  "office.import.field.cost": "Kos",
  "office.import.field.stock": "Stok sedia ada",
  "office.import.ignored": "Tidak diimport: {columns}.",
  "office.import.later":
    "Stok dan kos diambil daripada: {columns}. Stok menjadi kiraan stok sedia ada setiap item dan menghidupkan penjejakan stok; kos disimpan di hab sahaja.",
  "office.import.stockOwnersOnly":
    "Fail ini menetapkan stok sedia ada, dan di kedai ini hanya pemilik mengira stok (Tetapan kedai). Minta pemilik mengimportnya, atau buang lajur stok daripada fail.",
  "office.import.notesTitle": "Membaca fail ini",
  "office.import.note.parents":
    "Baris yang hanya menerangkan produk bervarian ditinggalkan, dan variannya diimport: {count}.",
  "office.import.note.details":
    "Baris yang hanya menambah gambar atau butiran kepada item di atasnya ditinggalkan: {count}.",
  "office.import.note.inactive": "Item yang diarkibkan atau tidak dijual ditinggalkan: {count}.",
  "office.import.note.variants":
    'Setiap varian menjadi item tersendiri, dinamakan "Item (Pilihan)", dengan SKU, kod bar dan stoknya sendiri. Untuk mengumpulkannya di bawah satu item di kaunter, buka setiap satu di Menu dan pilih Varian bagi. Varian dalam fail ini: {count}.',
  "office.import.note.paths":
    'Kategori bertingkat mengambil tingkat terakhir: "Minuman > Panas" menjadi "Panas".',
  "office.import.note.taxDefault":
    "Item yang cukainya bukan tepat salah satu kod cukai kedai menggunakan cukai lalai kedai, {code}: {count}.",
  "office.import.note.tax":
    "Item baharu menggunakan cukai lalai kedai, {code}, melainkan fail menamakan salah satu kod cukai kedai atau kadar yang hanya ada pada satu kod. Semak kod cukai selepas mengimport.",
  "office.import.note.modifiers":
    "Pilihan tambahan tidak diimport: sediakannya dalam tab Pilihan menu, kemudian tambahkannya pada item.",
  "office.import.note.taxRow": 'Cukai "{value}" dikekalkan sebagai cukai lalai kedai, {code}.',
  "office.import.note.byWeight": "Item yang dijual ikut berat dijual sekilogram: {count}.",
  "office.import.note.unitUnknown":
    "Unit selain kg, l, m atau seunit dibiarkan seperti sedia ada: {count}.",
  "office.import.note.unitRow":
    'Unit "{value}" bukan kg, l atau m: cara item dijual tidak berubah.',
  "office.import.note.sameName": "Tiada pilihan sendiri: namanya sama dengan baris di atas.",
  "office.import.error.noName": "Pilih lajur yang mengandungi nama item.",
  "office.import.error.mapping": "Lajur fail telah berubah. Pilih fail sekali lagi.",
  "office.import.error.xls":
    "Ini fail Excel lama (.xls). Dalam Excel, simpan sebagai .xlsx atau CSV UTF-8, kemudian pilih semula.",
  "office.import.error.xlsx":
    "Fail Excel ini tidak boleh dibaca. Simpan helaian pertamanya sebagai CSV UTF-8 dan pilih fail itu.",
  "office.import.error.xlsxSize":
    "Fail Excel ini terlalu besar apabila dibuka. Simpan helaian pertamanya sebagai CSV dan pilih fail itu.",
  "office.import.error.xlsxColumns": "Helaian ini mempunyai lebih daripada {max} lajur.",
  "office.import.error.binary": "Ini bukan fail CSV atau Excel.",
};

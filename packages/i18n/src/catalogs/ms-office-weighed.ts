/** Malay back office messages for items sold by weight or length; keys match `enOfficeWeighed`. */
import type { OfficeWeighedKey } from "./en-office-weighed";

export const msOfficeWeighed: Record<OfficeWeighedKey, string> = {
  "office.product.soldBy": "Dijual mengikut",
  "office.product.piece": "Seunit",
  "office.product.kg": "Kilogram (kg)",
  "office.product.l": "Liter (l)",
  "office.product.m": "Meter (m)",
  "office.product.soldByHint":
    "Kaunter meminta berat atau panjang, atau membacanya daripada label penimbang.",
  "office.product.pricePer": "Harga per {unit}",
  "office.product.tare": "Tara ({unit})",
  "office.product.tareHelp":
    "Berat bekas, dalam {unit}: 0.015 ialah 15 perseribu. Ditolak apabila kaunter menimbang bersama bekas.",
  "office.product.tareError":
    "Tulis tara dalam {unit} dengan paling banyak tiga perpuluhan, seperti 0.015.",
  "office.product.scaleCode": "Kod penimbang",
  "office.product.scaleCodeHelp":
    "Nombor item yang ditetapkan pada penimbang kedai, 1 hingga 999999.",
  "office.product.scaleCodeError": "Kod penimbang ialah nombor dari 1 hingga 999999.",
  "office.product.measuredNoOpenPrice":
    "Item yang dijual mengikut berat atau panjang sentiasa dijual pada harga per unitnya.",
  "office.menu.sharedScaleCode": "Kod penimbang sama dengan item lain",
  "office.menu.sharedScaleCodes":
    "Beberapa item berkongsi kod penimbang: {codes}. Beri setiap item kodnya sendiri, supaya label penimbang menemui item yang betul.",
  "office.menu.scaleCodeShort": "Penimbang {code}",
  "office.menu.searchWeighed": "Nama, SKU, kod bar atau kod penimbang",
  "office.import.scaleCode": "Penimbang {code}",
  "office.import.tare": "tara {tare}",
  "office.scale.title": "Label penimbang",
  "office.scale.help":
    "Penimbang kedai mencetak kod bar bermula 20 hingga 29 yang membawa kod penimbang item dan harga atau beratnya. Tambah peraturan bagi setiap permulaan yang dicetak oleh penimbang anda.",
  "office.scale.none":
    "Tiada peraturan: label penimbang dimatikan, dan setiap kod bar dicari sebagai kod produk.",
  "office.scale.prefix": "Bermula dengan",
  "office.scale.embedded": "Membawa",
  "office.scale.price": "Harga",
  "office.scale.weight": "Berat",
  "office.scale.layout": "Susunan",
  "office.scale.layoutItem": "Kod item {item} digit, nilai {value} digit",
  "office.scale.layoutItemCheck": "Kod item {item} digit, digit semak harga, nilai {value} digit",
  "office.scale.decimals": "Perpuluhan",
  "office.scale.example": "Nilai 12345 dibaca sebagai {value}.",
  "office.scale.add": "Tambah peraturan",
  "office.scale.remove": "Buang peraturan untuk {prefix}",
  "office.scale.test": "Cuba kod bar",
  "office.scale.testHint":
    "Taip atau imbas label daripada penimbang anda untuk melihat cara kaunter membacanya dengan peraturan ini.",
  "office.scale.reads.weight": "Kod penimbang {item}: {name}, {quantity} × {unitPrice} = {amount}.",
  "office.scale.reads.price": "Kod penimbang {item}: {name}, {price}.",
  "office.scale.reads.priceEstimate":
    "Kod penimbang {item}: {name}, {price} (kira-kira {quantity}).",
  "office.scale.reads.unknownWeight":
    "Kod penimbang {item}, berat {quantity}: belum ada item dengan kod penimbang ini.",
  "office.scale.reads.unknownPrice":
    "Kod penimbang {item}, harga {price}: belum ada item dengan kod penimbang ini.",
  "office.scale.reads.mismatch":
    "Kod penimbang {item}: {name} dijual seunit, tetapi label ini membawa berat.",
  "office.scale.reads.notLabel": "Bukan label penimbang: kaunter mencarinya sebagai kod produk.",
  "office.scale.reads.noRule":
    "Tiada peraturan untuk kod bar bermula {prefix}: kaunter mencarinya sebagai kod produk.",
  "office.scale.reads.noValue":
    "Nilai label ini sifar atau terlalu besar, jadi kaunter tidak akan membacanya.",
  "office.scale.reads.checkDigit": "Digit terakhir (digit semak) tidak sepadan: semak nombornya.",
  "office.scale.unsaved":
    "Dibaca dengan peraturan pada skrin; simpan untuk menggunakannya di kaunter.",
  "office.scale.error.prefix": "Pilih permulaan dari 20 hingga 29.",
  "office.scale.error.embedded": "Pilih sama ada label membawa harga atau berat.",
  "office.scale.error.layout": "Pilih salah satu susunan.",
  "office.scale.error.decimals": "Harga ada 0 hingga 2 perpuluhan, berat 0 hingga 3.",
  "office.scale.error.duplicatePrefix": "Setiap permulaan hanya boleh ada satu peraturan.",
  "office.scale.error.title": "Label penimbang: {problem}",
};

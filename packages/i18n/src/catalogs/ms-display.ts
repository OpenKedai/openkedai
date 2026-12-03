import type { DisplayKey, DisplayServerKey } from "./en-display";

/** Malay messages for the customer display; keys and placeholders match `enDisplay`. */
export const msDisplay: Record<DisplayKey, string> = {
  "display.title": "Paparan pelanggan",
  "display.welcome": "Selamat datang",
  "display.subtotal": "Jumlah kecil",
  "display.discount": "Diskaun",
  "display.serviceCharge": "Caj perkhidmatan {rate}",
  "display.tax": "{code} {rate}",
  "display.includesTax": "Termasuk {code} {amount}",
  "display.total": "Jumlah",
  "display.due": "Perlu dibayar",
  "display.part": "Bahagian {number} daripada {count}",
  "display.tendered": "Tunai",
  "display.change": "Baki",
  "display.payOnReader": "Sila bayar di mesin kad",
  "display.scanQr": "Imbas dengan aplikasi bank anda",
  "display.enterAmount": "Masukkan {amount}",
  "display.thanks": "Terima kasih!",
  "display.paid": "Dibayar {amount}",
  "display.moreLines": "dan {count} item lagi",
  "display.offline": "Tidak bersambung ke hab kedai",
  "display.pairTitle": "Pasangkan paparan ini",
  "display.pairHint":
    "Di kaunter yang perlu diikutinya, buka Tetapan → Paparan pelanggan → Pasangkan paparan, atau Peranti di pejabat belakang, dan masukkan kodnya.",
  "display.code": "Kod pasangan",
  "display.name": "Nama",
  "display.defaultName": "Paparan pelanggan",
  "display.pair": "Pasangkan",
  "display.removed": "Paparan ini telah dikeluarkan. Pasangkan semula untuk menggunakannya.",
  "display.updating": "Hab telah dikemas kini. Memuat semula…",
  "display.unpair": "Nyahpasang",
  "display.fullScreen": "Skrin penuh",
  "display.language": "Bahasa",
  "display.connecting": "Menyambung ke hab kedai…",
  "display.pairFailed": "Kod itu tidak berfungsi. Semak semula, atau buat kod baharu.",
  "display.staffMenu": "Menu paparan",
  "display.unpairConfirm":
    "Nyahpasang paparan ini? Ia memerlukan kod baharu daripada kaunter atau pejabat belakang.",

  "settings.display": "Paparan pelanggan",
  "settings.display.intro":
    "Skrin yang menghadap pelanggan menunjukkan pesanan kaunter ini semasa anda memasukkannya.",
  "settings.display.pair": "Pasangkan paparan",
  "settings.display.open": "Pada paparan, buka {address} dan masukkan kodnya.",
  "settings.display.none": "Tiada paparan yang mengikut kaunter ini.",
  "settings.display.needsHub": "Paparan pelanggan memerlukan hab.",
  "settings.display.remove": "Keluarkan",

  "office.display.add": "Tambah paparan pelanggan",
  "office.display.chooseTill": "Kaunter mana yang perlu diikutinya?",
  "office.display.kind": "Paparan pelanggan · menunjukkan {till}",
  "office.display.steps":
    "Pada paparan, buka alamat di bawah dalam pelayarnya, atau imbas kod QR dengannya, dan masukkan kodnya. Paparan itu kemudian menunjukkan pesanan kaunter yang dipilih kepada pelanggan.",
  "office.display.address": "Alamat untuk dibuka pada paparan",
  "office.display.noTills": "Pasangkan kaunter dahulu: paparan pelanggan mengikut satu kaunter.",
};

export const msDisplayServer: Record<DisplayServerKey, string> = {
  "server.display.notADisplay": "Ini bukan kunci paparan pelanggan.",
  "server.display.noSuchRegister": "Kaunter itu tiada dalam kedai ini.",
};

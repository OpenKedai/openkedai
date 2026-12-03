import type { GuestKey, GuestServerKey } from "./en";

/** Malay messages for QR table ordering; keys and placeholders match `enGuest`. */
export const msGuest: Record<GuestKey, string> = {
  "guest.loading": "Memuatkan menu…",
  "guest.noCode": "Imbas kod QR di meja anda untuk melihat menu dan membuat pesanan.",
  "guest.offline": "Tidak dapat menghubungi kedai. Semak sambungan anda dan cuba lagi.",
  "guest.retry": "Cuba lagi",
  "guest.table": "Meja {name}",
  "guest.language": "Bahasa",
  "guest.all": "Semua",
  "guest.add": "Tambah",
  "guest.addToOrder": "Tambah ke pesanan · {amount}",
  "guest.quantity": "Kuantiti",
  "guest.less": "Kurang satu",
  "guest.more": "Tambah satu",
  "guest.note": "Nota untuk dapur",
  "guest.notePlaceholder": "Contohnya: tanpa cili",
  "guest.required": "Pilih {count}",
  "guest.upTo": "Pilih sehingga {count}",
  "guest.between": "Pilih {min} hingga {max}",
  "guest.close": "Tutup",
  "guest.viewOrder": "Lihat pesanan ({count})",
  "guest.yourOrder": "Pesanan anda",
  "guest.empty": "Belum ada apa-apa. Ketik item untuk menambahnya.",
  "guest.remove": "Buang",
  "guest.itemsTotal": "Jumlah item",
  "guest.send": "Hantar kepada staf",
  "guest.sending": "Menghantar…",
  "guest.tooManyLines": "Anda boleh menghantar sehingga {count} item sekali gus.",
  "guest.sent": "Telah dihantar. Staf akan mengesahkan pesanan anda sebentar lagi.",
  "guest.sentConfirmed": "Telah dihantar. Pesanan anda disahkan.",
  "guest.prices.exclusive": "Harga belum termasuk SST.",
  "guest.prices.serviceCharge": "Caj perkhidmatan {rate} dikenakan.",
  "guest.payAtCounter": "Bayar di kaunter apabila selesai.",
  "guest.state.paused":
    "Pesanan melalui telefon dihentikan sementara. Sila pesan dengan staf kami.",
  "guest.state.seatFirst": "Sila minta staf kami menempatkan anda, kemudian pesan di sini.",
  "guest.orders": "Pesanan anda",
  "guest.status.waiting": "Menunggu staf",
  "guest.status.accepted": "Disahkan",
  "guest.status.rejected": "Tidak diterima. Sila tanya staf kami.",
  "guest.status.cancelled": "Dibatalkan",
  "guest.status.expired": "Tidak dijawab dalam masa. Sila tanya staf kami.",
  "guest.cancel": "Batal",
  "guest.bill": "Bil anda",
  "guest.billTotal": "Jumlah setakat ini",

  "office.nav.guest": "Pesanan QR",
  "office.guest.title": "Pesanan QR",
  "office.guest.hint":
    "Pelanggan mengimbas kod QR di meja, melihat menu di telefon dalam bahasa mereka dan menghantar pesanan. Staf mengesahkannya di POS, kemudian ia dihantar ke dapur. Pelanggan membayar di kaunter.",
  "office.guest.needsHttps":
    "Pesanan QR memerlukan alamat awam https:// untuk hab ini, supaya pelanggan yang menggunakan data mudah alih boleh sampai. Tetapkan OPENKEDAI_PUBLIC_URL, atau gunakan pemasangan awan (lihat panduan pesanan QR).",
  "office.guest.address": "Pelanggan sampai ke hab ini di {url}",
  "office.guest.enabled": "Terima pesanan melalui kod QR",
  "office.guest.paused": "Jeda: pelanggan nampak menu tetapi tidak boleh menghantar pesanan",
  "office.guest.autoAccept":
    "Hantar pesanan ke dapur tanpa pengesahan staf (hanya untuk pelanggan yang telah ditempatkan oleh staf)",
  "office.guest.openTablesOnly":
    "Terima pesanan hanya di meja yang pesanannya telah dibuka oleh staf",
  "office.guest.showBill": "Tunjukkan bil semasa kepada pelanggan",
  "office.guest.codes": "Kod QR",
  "office.guest.codes.table": "Kod tetap di setiap meja",
  "office.guest.codes.tableHint":
    "Cetak sekali dan lekatkan di meja. Setiap kumpulan hanya nampak pesanannya sendiri: selepas kumpulan membayar, pelanggan seterusnya bermula semula.",
  "office.guest.codes.sitting": "Kod baharu untuk setiap kumpulan, dicetak di POS",
  "office.guest.codes.sittingHint":
    "Staf mencetak slip apabila menempatkan pelanggan (Pesanan QR, Cetak kod meja). Kod tidak berfungsi lagi selepas kumpulan itu membayar.",
  "office.guest.tables": "Kod QR meja",
  "office.guest.noTables": "Sediakan meja anda di halaman Meja dahulu.",
  "office.guest.print": "Cetak semua",
  "office.guest.download": "Muat turun",
  "office.guest.replace": "Ganti kod",
  "office.guest.replaceAll": "Ganti semua kod",
  "office.guest.confirmReplace":
    "Kod QR di {name} tidak akan berfungsi lagi dan anda perlu mencetak yang baharu. Ganti?",
  "office.guest.confirmReplaceAll":
    "Kod QR setiap meja tidak akan berfungsi lagi dan anda perlu mencetak yang baharu. Ganti semuanya?",
  "office.guest.scan": "Imbas untuk memesan",
  "office.guest.sittingCodes":
    "Kod dicetak di POS untuk setiap kumpulan, jadi tiada apa untuk dicetak di sini.",

  "qr.title": "Pesanan QR",
  "qr.button": "Pesanan QR ({count})",
  "qr.waiting": "Pesanan QR menunggu pengesahan: {count}",
  "qr.none": "Tiada pesanan QR yang menunggu.",
  "qr.accept": "Terima",
  "qr.reject": "Tolak",
  "qr.confirmReject":
    "Tolak pesanan ini dari meja {table}? Pelanggan akan diminta memesan dengan staf.",
  "qr.table": "Meja {name}",
  "qr.minutes": "{minutes} min lalu",
  "qr.accepted": "Diterima dan dihantar ke dapur.",
  "qr.auto": "Diterima secara automatik",
  "qr.recent": "Diterima secara automatik",
  "qr.pause": "Jeda pesanan QR",
  "qr.paused": "Pesanan QR dijeda. Pelanggan nampak menu tetapi tidak boleh menghantar pesanan.",
  "qr.resume": "Sambung pesanan QR",
  "qr.printHere": "Cetak pesanan QR yang diterima secara automatik di peranti ini",
  "qr.printCode": "Cetak kod meja",
  "qr.chooseTable": "Meja mana yang anda tempatkan?",
  "qr.codePrinted": "Kod untuk meja {table} sedang dicetak.",
  "qr.codeOnScreen":
    "Tiada pencetak resit di sini. Biarkan pelanggan di meja {table} mengimbas skrin ini.",
  "qr.tableTaken":
    "Meja {table} masih ada pesanan terbuka ({total}, {minutes} min). Adakah ini pelanggan yang sama?",
  "qr.tableTakenMany": "Meja {table} masih ada {count} pesanan terbuka:",
  "qr.openOrderLine": "{total} · {minutes} min",
  "qr.sameAsLatest": "Adakah ini pelanggan bagi pesanan yang terbaharu?",
  "qr.newGuestsNote":
    "Pelanggan baharu mendapat pesanan sendiri. Pesanan terbuka kekal untuk anda selesaikan.",
  "qr.sameGuests": "Pelanggan sama",
  "qr.newGuests": "Pelanggan baharu",
  "qr.unavailable":
    "Pesanan QR dimatikan. Pemilik menghidupkannya di pejabat belakang (ia memerlukan alamat https:// hab).",

  "print.qr.title": "Imbas untuk memesan",
  "print.qr.steps": "Pilih di telefon dan hantar. Staf akan mengesahkannya. Bayar di kaunter.",
  "print.qr.stepsAuto": "Pilih di telefon dan hantar. Ia terus ke dapur. Bayar di kaunter.",
  "print.qr.party": "Kod ini untuk kumpulan anda sahaja.",
};

export const msGuestServer: Record<GuestServerKey, string> = {
  "server.guest.notFound": "Kod QR ini tidak berfungsi. Sila tanya staf kami.",
  "server.guest.off":
    "Pesanan melalui kod QR dimatikan buat masa ini. Sila pesan dengan staf kami.",
  "server.guest.slowDown": "Terlalu banyak permintaan. Tunggu seminit dan cuba lagi.",
  "server.guest.paused":
    "Pesanan melalui telefon dihentikan sementara. Sila pesan dengan staf kami.",
  "server.guest.seatFirst": "Sila minta staf kami menempatkan anda, kemudian pesan di sini.",
  "server.guest.unavailable":
    "Sesuatu yang anda pilih sudah tiada dalam menu. Semak pesanan anda dan cuba lagi.",
  "server.guest.choices":
    "Beberapa pilihan tidak sepadan dengan menu. Semak pesanan anda dan cuba lagi.",
  "server.guest.tooManyWaiting":
    "Meja anda sudah ada pesanan yang menunggu staf. Sila tunggu sehingga ia disahkan.",
  "server.guest.requestNotFound": "Permintaan pesanan tidak wujud",
  "server.guest.alreadyDecided": "Permintaan pesanan ini telah dijawab",
  "server.guest.needsHttps":
    "Pesanan QR memerlukan alamat awam https:// hab (OPENKEDAI_PUBLIC_URL).",
  "server.guest.notSittingCodes":
    "Kedai ini menggunakan kod QR tetap di setiap meja. Pilih kod untuk setiap kumpulan di pejabat belakang dahulu.",
  "server.guest.noTable": "Meja tidak wujud",
};

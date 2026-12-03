import type { EInvoiceKey } from "./en";

/** Malay messages for e-invoicing (LHDN MyInvois). */
export const msEInvoice: Record<EInvoiceKey, string> = {
  "office.nav.einvoice": "e-Invois",
  "office.einvoice.title": "e-Invois (MyInvois)",
  "office.einvoice.hint":
    "e-Invois MyInvois menamakan perniagaan anda sebagai pembekal. Isikan butiran ini seperti yang didaftarkan dengan LHDN dan SSM. Tiada apa-apa dihantar ke MyInvois sehingga anda memasukkan kunci MyInvois dalam Pemalam.",
  "office.einvoice.business": "Perniagaan",
  "office.einvoice.legalName": "Nama berdaftar",
  "office.einvoice.legalNameHint":
    "Seperti yang didaftarkan dengan SSM. Ia mungkin berbeza daripada nama kedai.",
  "office.einvoice.tin": "Nombor pengenalan cukai (TIN)",
  "office.einvoice.tinHint": "Daripada MyTax, contohnya C12345678900.",
  "office.einvoice.idType": "Didaftarkan dengan",
  "office.einvoice.idType.BRN": "Nombor pendaftaran perniagaan (SSM)",
  "office.einvoice.idType.NRIC": "Nombor MyKad",
  "office.einvoice.idType.PASSPORT": "Nombor pasport",
  "office.einvoice.idType.ARMY": "Nombor tentera",
  "office.einvoice.idNumber": "Nombor pendaftaran",
  "office.einvoice.activityCode": "Kod MSIC",
  "office.einvoice.activityCodeHint":
    "Kod industri 5 digit dalam pendaftaran anda, contohnya 56302 untuk kedai kopi.",
  "office.einvoice.activity": "Aktiviti perniagaan",
  "office.einvoice.email": "E-mel (pilihan)",
  "office.einvoice.address": "Alamat berdaftar",
  "office.einvoice.addressLine": "Alamat baris {n}",
  "office.einvoice.city": "Bandar",
  "office.einvoice.postcode": "Poskod",
  "office.einvoice.state": "Negeri",
  "office.einvoice.choose": "Pilih…",
  "office.einvoice.fromSettings":
    "Nombor telefon dan nombor SST pada e-Invois ialah yang dalam Tetapan kedai.",
  "office.einvoice.openSettings": "Buka Tetapan kedai",
  "office.einvoice.taxTypes": "Jenis cukai",
  "office.einvoice.taxTypesHint":
    "Cara setiap kod cukai dilaporkan kepada MyInvois. Kekalkan lalai melainkan penasihat cukai anda berkata lain.",
  "office.einvoice.taxTypeDefault": "{name} (lalai)",
  "office.einvoice.taxType.01": "Cukai jualan",
  "office.einvoice.taxType.02": "Cukai perkhidmatan",
  "office.einvoice.taxType.06": "Tidak berkenaan",
  "office.einvoice.taxType.E": "Pengecualian cukai",
  "office.einvoice.ready": "Butiran ini sedia untuk e-Invois.",
  "office.einvoice.notReady":
    "Sesetengah butiran tiada atau tidak sah, jadi e-Invois belum boleh dibuat.",
  "office.einvoice.ownerOnly": "Hanya pemilik boleh menukar butiran ini.",
  "office.einvoice.problem.required": "Wajib diisi.",
  "office.einvoice.problem.tooLong": "Terlalu panjang.",
  "office.einvoice.problem.format": "Format tidak betul.",
  "office.einvoice.problem.unknown": "Bukan kod yang MyInvois kenali.",
  "office.einvoice.problem.phone":
    "Tambah nombor telefon 8 hingga 20 digit dalam Tetapan kedai, contohnya 03-1234 5678.",
  "office.einvoice.problem.sst": "Nombor SST dalam Tetapan kedai melebihi 35 aksara.",
  "office.einvoice.send.title": "Penghantaran ke MyInvois",
  "office.einvoice.send.off":
    "Penghantaran dimatikan. Untuk menghantar e-Invois disatukan setiap bulan, masukkan ID klien dan rahsia MyInvois anda dalam Pemalam, di bawah e-Invois MyInvois.",
  "office.einvoice.send.openPlugins": "Buka Pemalam",
  "office.einvoice.send.sandbox": "Hab ini menghantar ke sandbox MyInvois, untuk ujian.",
  "office.einvoice.send.dueDay":
    "Dihantar pada hari ke-{day} bulan itu, atau tidak lama selepasnya.",
  "office.einvoice.send.state.not sent": "belum dihantar",
  "office.einvoice.send.state.checking": "dihantar, MyInvois sedang menyemaknya",
  "office.einvoice.send.state.valid": "diterima oleh MyInvois",
  "office.einvoice.send.state.problem": "MyInvois tidak menerimanya",
  "office.einvoice.send.state.empty": "tiada jualan untuk dihantar",
  "office.einvoice.send.blocker.profile":
    "Isikan butiran perniagaan di atas sebelum e-Invois boleh dihantar.",
  "office.einvoice.send.blocker.busy": "MyInvois sibuk. Hab akan cuba lagi sebentar lagi.",
  "office.einvoice.send.blocker.error": "Hab tidak dapat menghantar ke MyInvois: {message}",
  "office.einvoice.send.month": "Bulan",
  "office.einvoice.send.status": "Status",
  "office.einvoice.send.receipts": "Resit",
  "office.einvoice.send.total": "Jumlah",
  "office.einvoice.send.document": "e-Invois {number}",
  "office.einvoice.send.again": "Hantar semula",
  "office.einvoice.send.now": "Hantar sekarang",
  "office.einvoice.send.sent": "Dihantar. MyInvois biasanya menyemaknya dalam beberapa minit.",
  "office.einvoice.send.nothing": "Tiada jualan untuk dihantar bagi bulan itu.",
};

import type { StaffKey } from "./en";

/** Malay messages for staff hours and sales by staff; keys and placeholders match `enStaff`. */
export const msStaff: Record<StaffKey, string> = {
  "login.clock": "Masuk atau keluar kerja",
  "login.clockTitle": "Masukkan PIN anda untuk masuk atau keluar kerja",
  "login.signIn": "Log masuk",
  "login.clockedIn": "{name} masuk kerja pada {time}.",
  "login.clockedOut": "{name} keluar kerja pada {time}.",

  "register.clockIn": "Masuk kerja",
  "register.clockedIn": "Masuk sejak {time}",

  "attendance.title": "Waktu kerja",
  "attendance.in": "{name}, anda masuk kerja sejak {time}.",
  "attendance.out": "{name}, anda belum masuk kerja.",
  "attendance.clockIn": "Masuk kerja",
  "attendance.clockOut": "Keluar kerja",
  "attendance.required": "Masuk kerja dahulu untuk mula menjual pada peranti ini.",
  "attendance.previous": "Hari sebelumnya",
  "attendance.next": "Hari berikutnya",
  "attendance.empty": "Tiada sesiapa masuk kerja pada hari ini.",
  "attendance.duration": "{hours} j {minutes} min",
  "attendance.status.open": "Sedang bekerja",
  "attendance.status.missing_out": "Tiada waktu keluar",
  "attendance.status.missing_in": "Tiada waktu masuk",
  "attendance.fix": "Betulkan",
  "attendance.time": "Waktu (JJ:MM)",
  "attendance.reason": "Sebab",
  "attendance.save": "Simpan",
  "attendance.badTime": "Masukkan waktu seperti 17:30.",
  "attendance.corrected": "Dibetulkan oleh {name}: {reason}",
  "attendance.fixHint":
    "Waktu yang terlepas tidak sekali-kali diisi sendiri. Tambah waktu yang betul, atau buang waktu yang salah; perubahan disimpan bersama nama dan sebab anda.",

  "settings.clockInRequired": "Staf mesti masuk kerja sebelum menjual pada peranti ini",
  "settings.clockInRequiredHint":
    "Staf masuk dan keluar kerja di pad PIN atau skrin Waktu kerja. Waktu kerja dan jualan mengikut staf ada di pejabat belakang.",

  "item.soldBy": "Dijual oleh",
  "item.soldByLocked":
    "Hanya pemilik atau pengurus boleh menukar penjual bagi item yang ditambah oleh orang lain.",
  "cart.soldBy": "Dijual oleh {name}",

  "office.nav.attendance": "Waktu kerja staf",
  "office.attendance.title": "Waktu kerja staf",
  "office.attendance.intro":
    "Waktu masuk dan keluar kerja dari POS, mengikut staf dan hari. Waktu yang tiada ditandakan, tidak diteka: betulkan di sini.",
  "office.attendance.date": "Tarikh",
  "office.attendance.times": "Waktu",
  "office.attendance.hours": "Jam",
  "office.attendance.total": "Jumlah",
  "office.attendance.open": "masih bekerja",
  "office.attendance.missingIn": "tiada waktu masuk",
  "office.attendance.missingOut": "tiada waktu keluar",
  "office.attendance.empty": "Tiada sesiapa masuk kerja dalam tempoh ini.",
  "office.attendance.export": "Muat turun waktu kerja (CSV)",
  "office.attendance.fix": "Betulkan",
  "office.attendance.fixTitle": "Betulkan waktu kerja {name} pada {date}",
  "office.attendance.addIn": "Masuk",
  "office.attendance.addOut": "Keluar",
  "office.attendance.remove": "Buang {time}",
  "office.attendance.time": "Waktu",
  "office.attendance.reason": "Sebab",
  "office.attendance.corrected": "dibetulkan",
  "office.attendance.removed": "Waktu yang dibuang",
  "office.attendance.removedBy": "{time}, dibuang oleh {name}: {reason}",
  "office.attendance.newTime": "Tambah waktu masuk atau keluar yang terlepas",
  "office.attendance.member": "Staf",
  "office.attendance.kind": "Masuk atau keluar",
  "office.attendance.note":
    "Jam ialah minit penuh dari waktu masuk hingga keluar, dikira pada hari sesi bermula.",

  "office.reports.byStaff": "Jualan mengikut staf",
  "office.reports.staffNote":
    "Setiap item dikira untuk staf yang menjualnya: orang yang menambahnya, kecuali ditukar di POS. Diskaun bil dikongsi antara item; bayaran balik ditolak daripada penjual item yang dipulangkan. Caj perkhidmatan tidak dikira.",
  "office.reports.staff": "Staf",
  "office.reports.refunded": "Dipulangkan",
  "office.reports.staffSales": "Jualan",
  "office.reports.salesExTax": "Jualan tanpa SST",
  "office.reports.export.staff": "Jualan mengikut staf",
};

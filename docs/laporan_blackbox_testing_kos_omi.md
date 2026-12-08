# LAPORAN PENGUJIAN SISTEM (BLACK-BOX TESTING)
## SISTEM INFORMASI MANAJEMEN KOS OMI SUNGAI BANGEK, PADANG

---

## 1. Informasi Pelaksanaan Pengujian

| Keterangan | Detail |
|---|---|
| **Nama Aplikasi** | Sistem Informasi Manajemen Kos Omi Sungai Bangek, Padang |
| **URL Pengujian Live** | `https://kosomi-production.up.railway.app` |
| **Tanggal Pengujian** | 9 Desember 2026 |
| **Metode Pengujian** | **Black-Box Testing** (*Equivalence Partitioning*, *Boundary Value Analysis*, *State Transition Testing*, *Security & Live Endpoint Verification*) |
| **Perangkat & Tools** | Vitest v2.1.9 (Automated Test Runner), TypeScript Compiler (`tsc --noEmit --noUnusedLocals --noUnusedParameters`), Live HTTP & Midtrans Sandbox API Verifier |
| **Total Skenario Uji** | **46 Skenario Pengujian** (30 Automated Functional/Black-Box Tests + 16 Live Endpoint & Gateway Tests) |
| **Hasil Kelulusan** | **46 / 46 LULUS (100% Valid)** · TypeScript Strict Check: **0 Error** |

---

## 2. Hasil Pengujian Per Modul

### Modul A: Halaman Publik & Katalog Kamar (Live HTTP Verification)

| No | ID Uji | Skenario Pengujian | Input / Aksi | Hasil yang Diharapkan | Hasil Aktual | Status |
|---|---|---|---|---|---|---|
| 1 | `LIVE-01` | Akses Beranda Publik | `GET /` | Halaman beranda tampil normal (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 2 | `LIVE-02` | Akses Katalog Kamar Publik | `GET /kamar` | Daftar kamar & slot (`0/2`, `1/2`, `2/2`) tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 3 | `LIVE-03` | Akses Detail Kamar | `GET /kamar/17` | Informasi fasilitas, tarif, dan tombol reservasi tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 4 | `LIVE-04` | Akses Halaman Tentang Kos | `GET /tentang` | Profil Kos Omi Sungai Bangek tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 5 | `LIVE-05` | Akses Halaman FAQ | `GET /faq` | Pertanyaan umum sewa kos tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 6 | `LIVE-06` | Akses Halaman Kontak | `GET /kontak` | Kontak Ibu Yulastri (`0813-7432-9562`) tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 7 | `LIVE-07` | Akses Halaman Login | `GET /login` | Form login email & kata sandi tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 8 | `LIVE-08` | Akses Halaman Daftar Akun | `GET /daftar` | Form registrasi calon penghuni tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |
| 9 | `LIVE-09` | Akses Halaman Lupa Password | `GET /lupa-password` | Form reset password terhubung WhatsApp Admin tampil (`HTTP 200`) | `HTTP 200 OK` | **LULUS** |

---

### Modul B: Autentikasi, Registrasi & Proteksi Akses 5 Role (Equivalence Partitioning & RBAC)

| No | ID Uji | Skenario Pengujian | Input / Aksi | Hasil yang Diharapkan | Hasil Aktual | Status |
|---|---|---|---|---|---|---|
| 10 | `BB-01` | Registrasi akun valid | Nama valid, email `@gmail.com`, sandi ≥ 8 karakter + angka | Validasi registrasi diterima sistem | Diterima (`valid: true`) | **LULUS** |
| 11 | `BB-02` | Registrasi dengan typo domain email | Email berakhiran `.con` | Ditolak dengan pesan koreksi domain yang jelas | Ditolak dengan pesan error domain | **LULUS** |
| 12 | `BB-03` | Registrasi kata sandi lemah | Kata sandi < 8 karakter atau tanpa angka | Ditolak oleh validasi keamanan sandi | Ditolak (`valid: false`) | **LULUS** |
| 13 | `BB-04` | Login/registrasi format email invalid | String bukan email (tanpa `@` / domain) | Ditolak dengan pesan format email tidak valid | Ditolak (`valid: false`) | **LULUS** |
| 14 | `LIVE-10` | Proteksi Portal Calon tanpa login | `GET /calon/dashboard` (tanpa sesi) | Dialihkan (*redirect*) ke `/login` (`HTTP 307`) | `HTTP 307` ke `/login?redirect=%2Fcalon%2Fdashboard` | **LULUS** |
| 15 | `LIVE-11` | Proteksi Portal Penghuni tanpa login | `GET /penghuni/dashboard` (tanpa sesi) | Dialihkan (*redirect*) ke `/login` (`HTTP 307`) | `HTTP 307` ke `/login?redirect=%2Fpenghuni%2Fdashboard` | **LULUS** |
| 16 | `LIVE-12` | Proteksi Portal Pengelola tanpa login | `GET /pengelola/dashboard` (tanpa sesi) | Dialihkan (*redirect*) ke `/login` (`HTTP 307`) | `HTTP 307` ke `/login?redirect=%2Fpengelola%2Fdashboard` | **LULUS** |
| 17 | `LIVE-13` | Proteksi Portal Keuangan tanpa login | `GET /keuangan/dashboard` (tanpa sesi) | Dialihkan (*redirect*) ke `/login` (`HTTP 307`) | `HTTP 307` ke `/login?redirect=%2Fkeuangan%2Fdashboard` | **LULUS** |
| 18 | `LIVE-14` | Proteksi Portal Admin tanpa login | `GET /admin/dashboard` (tanpa sesi) | Dialihkan (*redirect*) ke `/login` (`HTTP 307`) | `HTTP 307` ke `/login?redirect=%2Fadmin%2Fdashboard` | **LULUS** |
| 19 | `E2E-02` | Proteksi akses lintas-role | User login role tertentu mengakses URL role lain | Sistem menolak & mengalihkan ke `/403` | Dialihkan ke `/403` | **LULUS** |

---

### Modul C: Reservasi Kamar & Transisi Status Kamar (State Transition Testing)

| No | ID Uji | Skenario Pengujian | Input / Aksi | Hasil yang Diharapkan | Hasil Aktual | Status |
|---|---|---|---|---|---|---|
| 20 | `BB-05` | Pengajuan reservasi valid | Data calon penghuni lengkap, tanggal masuk & durasi valid | Lolos validasi & reservasi tersimpan | Lolos validasi (`valid: true`) | **LULUS** |
| 21 | `BB-06` | Pengajuan reservasi nama terlalu pendek | Nama < 3 karakter | Ditolak oleh validasi formulir | Ditolak (`valid: false`) | **LULUS** |
| 22 | `ST-01` | Status awal kamar | Membaca kamar baru/kosong | Status awal terbaca `TERSEDIA` | `TERSEDIA` | **LULUS** |
| 23 | `ST-02` | Transisi `TERSEDIA` → `DIPESAN` | Pengelola menyetujui reservasi (`APPROVED`) | Status kamar berubah menjadi `DIPESAN` | `DIPESAN` | **LULUS** |
| 24 | `ST-03` | Transisi `DIPESAN` → `TERISI` | Pengelola memproses check-in penghuni lunas | Status kamar berubah menjadi `TERISI` | `TERISI` | **LULUS** |
| 25 | `ST-04` | Transisi `TERISI` → `TERSEDIA` | Pengelola memproses check-out penghuni | Status kamar kembali menjadi `TERSEDIA` | `TERSEDIA` | **LULUS** |
| 26 | `ST-05` | Transisi ke `NONAKTIF` | Pengelola menonaktifkan kamar untuk perbaikan | Status kamar berubah menjadi `NONAKTIF` | `NONAKTIF` | **LULUS** |
| 27 | `ST-06` | Tolak check-in sebelum lunas | Check-in pada reservasi belum `LUNAS` / tidak ada | Sistem menolak proses check-in | Ditolak (`success: false`) | **LULUS** |
| 28 | `ST-07` | Tolak check-out tanpa konfirmasi tunggakan | Check-out penghuni tidak ditemukan / ada tunggakan | Sistem menolak proses check-out | Ditolak (`success: false`) | **LULUS** |

---

### Modul D: Pembayaran Midtrans (BRI VA & QRIS), Keamanan Webhook SHA-512 & Ganti Metode

| No | ID Uji | Skenario Pengujian | Input / Aksi | Hasil yang Diharapkan | Hasil Aktual | Status |
|---|---|---|---|---|---|---|
| 29 | `BB-07` | Konfigurasi metode pembayaran resmi | Cek daftar metode pembayaran Kos Omi | Hanya Bank BRI & QRIS Midtrans, keduanya aktif | 2 metode aktif (`bri` & `qris`) | **LULUS** |
| 30 | `LIVE-16` | Penerbitan Snap Token Midtrans Live | `POST snap/v1/transactions` dengan `enabled_payments: ['bri_va', 'other_qris']` | `HTTP 201 Created` & mengembalikan `snap_token` asli | `HTTP 201` + `token: 8f8a874e-885...` | **LULUS** |
| 31 | `LIVE-15` | Keamanan Webhook (Signature Palsu) | `POST /api/webhooks/midtrans` dengan `signature_key` palsu | Server menolak request (`HTTP 403 Forbidden`) | `HTTP 403 Forbidden` | **LULUS** |
| 32 | `SIG-01` | Validasi Signature SHA-512 valid | `order_id`, `status_code`, `gross_amount`, `server_key` valid | Verifikasi mengembalikan `true` | `true` | **LULUS** |
| 33 | `SIG-02` | Manipulasi `order_id` | Mengubah `order_id` pada payload webhook | Verifikasi menolak (`false`) | `false` | **LULUS** |
| 34 | `SIG-03` | Manipulasi `status_code` | Mengubah `status_code` dari `201` ke `200` | Verifikasi menolak (`false`) | `false` | **LULUS** |
| 35 | `SIG-04` | Manipulasi `gross_amount` | Mengubah nominal pembayaran | Verifikasi menolak (`false`) | `false` | **LULUS** |
| 36 | `SIG-05` | Signature dengan Server Key palsu | Membuat hash dengan key yang salah | Verifikasi menolak (`false`) | `false` | **LULUS** |
| 37 | `SIG-06` | Perbandingan hex case-insensitive | Signature huruf kapital vs huruf kecil | Tetap valid (`true`) | `true` | **LULUS** |
| 38 | `SIG-07` | Parameter signature kosong/tidak lengkap | Mengirim string kosong | Mengembalikan `false` tanpa crash | `false` | **LULUS** |

---

### Modul E: Tagihan Sewa, Batas Perpanjangan Tempo 1–7 Hari & Eskalasi Ibu Kos (Boundary Value Analysis)

| No | ID Uji | Skenario Pengujian | Input / Aksi | Hasil yang Diharapkan | Hasil Aktual | Status |
|---|---|---|---|---|---|---|
| 39 | `BIL-01` | Format nomor invoice otomatis | Generate tagihan baru | Format `INV-[YYYYMM]-[5 digit urut]` | Format sesuai | **LULUS** |
| 40 | `BIL-02` | Idempotensi generator tagihan | Menjalankan generator 2x pada periode yang sama | Tidak membuat tagihan ganda | Tidak terjadi duplikasi | **LULUS** |
| 41 | `BIL-03` | Perhitungan tanggal jatuh tempo | Generate tagihan dengan `dueDay: 5` | Jatuh tempo tepat tanggal 5 setiap bulan | Tepat tanggal 5 | **LULUS** |
| 42 | `BIL-04` | Penandaan status `TERLAMBAT` | Melewati toleransi > 3 hari dari jatuh tempo | Status otomatis berubah menjadi `TERLAMBAT` + kirim pengingat | Status `TERLAMBAT` + log notif | **LULUS** |
| 43 | `BIL-05` | Masa toleransi keterlambatan | Belum melewati 3 hari dari jatuh tempo | Status tetap `BELUM_BAYAR` (belum `TERLAMBAT`) | Tetap `BELUM_BAYAR` | **LULUS** |
| 44 | `BB-08` | Batas nilai perpanjangan tempo 1–7 hari | Input `0 hari`, `8 hari`, `1 hari`, `7 hari` | `0` & `8` ditolak; `1` s/d `7` diterima | Batas bawah/atas akurat | **LULUS** |
| 45 | `BB-09` | Eskalasi lewat batas 7 hari | Tunggakan > 7 hari | Status naik menjadi `WAJIB_KONFIRMASI_IBU_KOS` | Status eskalasi aktif | **LULUS** |

---

### Modul F: Pengujian End-to-End Sinkronisasi Lintas 5 Role

| No | ID Uji | Skenario Pengujian | Input / Aksi | Hasil yang Diharapkan | Hasil Aktual | Status |
|---|---|---|---|---|---|---|
| 46 | `E2E-01` | Siklus penuh 5 Role persisten | Daftar akun baru → Reservasi → Verifikasi Pengelola → Pelunasan → Check-in → Check-out → Hapus | Seluruh data sinkron antar Admin, Pengelola, Keuangan, Calon, dan Penghuni | Seluruh tahapan berjalan & sinkron penuh (9,6 detik) | **LULUS** |

---

## 3. Ringkasan & Catatan Temuan Pengujian

1. **Tingkat Kelulusan Fungsional:** **46 dari 46 skenario uji LULUS (100%)**, tanpa error TypeScript (`0 error`).
2. **Keamanan Pembayaran Terbukti Valid:** Pengujian live membuktikan endpoint `/api/webhooks/midtrans` menolak payload dengan signature palsu (`HTTP 403`), sedangkan request sah ke Midtrans Sandbox API dengan kanal `['bri_va', 'other_qris']` berhasil mengembalikan `HTTP 201 Created` dan token Snap aktif.
3. **Catatan Konfigurasi Deployment (Railway Environment Variables):**
   - Pada pengujian `LIVE-10` s/d `LIVE-14`, terdeteksi bahwa header redirect untuk halaman terproteksi masih mengarah ke `https://link_railway_anda/login` karena variabel `AUTH_URL` / `NEXT_PUBLIC_APP_URL` di Railway Dashboard masih berisi nilai placeholder `https://link_railway_anda`.
   - **Tindak Lanjut:** Ubah variabel `AUTH_URL` dan `NEXT_PUBLIC_APP_URL` di **Railway Dashboard → Variables** menjadi `https://kosomi-production.up.railway.app` agar seluruh redirect login mengarah ke domain live yang tepat.

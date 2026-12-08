# DOKUMENTASI LENGKAP ALUR & PROSES PEMBUATAN SISTEM INFORMASI MANAJEMEN KOS OMI SUNGAI BANGEK, PADANG

---

## 1. Gambaran Umum Sistem

**Sistem Informasi Manajemen Kos Omi** adalah aplikasi berbasis web (*web-based application*) yang dirancang untuk mendigitalisasi seluruh proses operasional **Kos Omi Sungai Bangek, Kota Padang** (Jalan Ekora, Sungai Bangek, Kel. Balai Gadang, Kec. Koto Tangah, Kota Padang, Sumatera Barat 25586 — dekat Kampus III UIN Imam Bonjol).

Sistem ini menggantikan pencatatan manual (buku tulis/chat WhatsApp tersebar) menjadi satu platform terpadu yang mencakup:
1. Katalog kamar publik dengan status kapasitas real-time (maksimal 2 orang per kamar: `0/2`, `1/2`, `2/2`).
2. Reservasi kamar online (termasuk pemesanan kamar kosong maupun bergabung pada slot kedua kamar yang masih berisi 1 orang).
3. Verifikasi berkas identitas (KTP) dan persetujuan reservasi oleh Pengelola Kos.
4. **Pembayaran otomatis terintegrasi Midtrans Payment Gateway** (khusus **Bank BRI Virtual Account** dan **QRIS**) untuk seluruh jenis pembayaran: Reservasi Awal, Tagihan Sewa Penghuni, serta Donasi / Iuran Duka Cita Sukarela.
5. Manajemen siklus check-in, check-out, jadwal sewa 3-bulanan, pengajuan perpanjangan waktu (*tempo* maksimal 7 hari), eskalasi langsung ke Ibu Kos, hingga laporan keuangan & audit aktivitas.

**URL Aplikasi Live (Production/Demo):** `https://kosomi-production.up.railway.app`

---

## 2. Arsitektur & Teknologi yang Digunakan

| Komponen | Teknologi | Fungsi dalam Sistem |
|---|---|---|
| **Framework Full-Stack** | Next.js 15 (App Router) + React + TypeScript | Antarmuka pengguna (*Frontend*) sekaligus Server Actions & API Routes (*Backend*) |
| **Styling & UI** | Tailwind CSS + Lucide React Icons | Desain responsif (*mobile-first*) untuk HP maupun desktop |
| **Database Cloud** | Neon PostgreSQL (Serverless) | Penyimpanan data persisten real-time seluruh entitas sistem |
| **ORM & Schema** | Drizzle ORM (`src/backend/db/schema.ts`) | Pemodelan relasi tabel PostgreSQL secara *type-safe* |
| **Autentikasi & Otorisasi** | NextAuth v5 (Auth.js) + bcryptjs | Login berbasis sesi aman, hashing kata sandi, dan pembatasan akses 5 *Role* (RBAC) |
| **Payment Gateway** | Midtrans Snap & Core API (`bri_va`, `other_qris`) | Penerbitan Nomor Virtual Account Bank BRI & QRIS dinamis + Webhook verifikasi otomatis |
| **Notifikasi & Komunikasi** | Integrasi WhatsApp (`wa.me`) & Log Notifikasi | Reset password via Admin, pengingat tagihan 3-bulanan, eskalasi tempo > 7 hari |
| **Pengujian (Testing)** | Vitest (Unit & Black-Box Testing) + TypeScript Strict Check | Verifikasi logika bisnis, signature Midtrans, transisi status kamar, dan sinkronisasi 5 role |
| **Hosting & Deployment** | GitHub + Railway Cloud (`kosomi-production.up.railway.app`) | Hosting aplikasi Next.js aktif 24 jam yang terhubung ke Neon PostgreSQL & Midtrans |

---

## 3. Struktur Database (PostgreSQL / Drizzle ORM)

Sistem menggunakan **9 tabel utama** di Neon PostgreSQL (`src/backend/db/schema.ts`):

1. **`users`** — Menyimpan data seluruh akun pengguna (`id`, `name`, `email`, `password_hash`, `phone`, `role`, `is_active`, `created_at`).
2. **`rooms`** — Menyimpan master data kamar Kos Omi (`id`, `code`, `floor`, `type`, `monthly_price`, `capacity`, `status`, `facilities`, `image_url`).
3. **`reservations`** — Menyimpan pengajuan sewa kamar dari Calon Penghuni (`id`, `code`, `user_id`, `room_code`, `check_in_date`, `duration_months`, `total_initial_payment`, `ktp_url`, `status`, `notes`).
4. **`tenancies`** — Menyimpan masa sewa aktif penghuni (`id`, `user_id`, `room_code`, `check_in_date`, `contract_end_date`, `status: AKTIF / SELESAI`).
5. **`invoices`** — Menyimpan seluruh tagihan (`BOOKING`, `DEPOSIT`, `SEWA_BULANAN`) beserta `invoice_number`, `amount`, `due_date`, `status` (`UNPAID`, `PENDING`, `SETTLEMENT`, `EXPIRED`, `CANCELLED`), `midtrans_order_id`, `snap_token`, dan `paid_at`.
6. **`payments`** — Menyimpan riwayat transaksi pembayaran Midtrans (`order_id`, `midtrans_transaction_id`, `payment_type`, `bank`, `gross_amount`, `transaction_status`, `fraud_status`, `settlement_time`).
7. **`notification_logs`** — Mencatat setiap notifikasi pengingat sewa, konfirmasi pembayaran lunas, check-in, check-out, dan donasi masuk.
8. **`audit_logs`** — Mencatat jejak audit (*audit trail*) seluruh aksi penting pengguna (login, verifikasi reservasi, pembayaran, perubahan tanggal masuk, pengaturan sistem).
9. **`settings`** — Menyimpan konfigurasi dinamis sistem dalam format JSON (jadwal perpanjangan tempo 1–7 hari, pengumuman duka cita aktif, daftar donasi sosial sukarela, serta pengaturan identitas kos).

---

## 4. Pembagian Hak Akses (Role-Based Access Control / 5 Role)

Sistem membagi pengguna ke dalam **5 peran (role)** dengan proteksi halaman otomatis (jika role mencoba mengakses halaman role lain, sistem mengalihkan ke halaman `/403` atau portal yang sesuai):

| Role | Hak Akses & Portal Utama |
|---|---|
| **Pengunjung Publik** | Melihat beranda (`/`), katalog kamar & ketersediaan slot (`/kamar`, `/kamar/[kode]`), profil kos (`/tentang`), `/faq`, `/kontak`, mendaftar akun (`/daftar`), dan lupa password (`/lupa-password`). |
| **1. `CALON_PENGHUNI`** | Mengajukan reservasi kamar (`/reservasi/[kodeKamar]`), memantau status verifikasi berkas (`/calon/dashboard`, `/calon/reservasi`), membayar tagihan awal via Midtrans (`/calon/pembayaran/[invoiceId]`), dan mengelola profil (`/calon/profil`). |
| **2. `PENGHUNI`** | Melihat ringkasan kamar & tagihan berjalan (`/penghuni/dashboard`), membayar tagihan sewa via Midtrans & mengajukan perpanjangan waktu maksimal 7 hari (`/penghuni/tagihan`), mencetak kuitansi PDF (`/penghuni/tagihan/[id]`), melihat riwayat transaksi (`/penghuni/riwayat`), berdonasi iuran duka cita via Midtrans, dan mengelola profil (`/penghuni/profil`). |
| **3. `PENGELOLA`** | Mengelola data & status kamar (`/pengelola/kamar`), memverifikasi KTP & menyetujui/menolak reservasi (`/pengelola/reservasi`), melakukan proses Check-in (`/pengelola/checkin`) & Check-out (`/pengelola/checkout`), serta mengelola daftar penghuni aktif dan tanggal masuk (`/pengelola/penghuni`). |
| **4. `KEUANGAN`** | Memantau ringkasan pemasukan (`/keuangan/dashboard`), memantau transaksi Midtrans & menerbitkan pengumuman/iuran duka cita (`/keuangan/transaksi`), memantau jadwal jatuh tempo 3-bulanan & mengirim pengingat WhatsApp (`/keuangan/tagihan`), serta mencetak/ekspor laporan keuangan (`/keuangan/laporan`). |
| **5. `ADMIN`** | Mengelola seluruh akun pengguna lintas role (`/admin/pengguna`), memantau Audit Log aktivitas sistem (`/admin/log-aktivitas`), memantau Log Notifikasi (`/admin/notifikasi`), dan mengatur konfigurasi sistem (`/admin/pengaturan`). |

---

## 5. Alur Sistem Secara Rinci (End-to-End Flow)

### 5.1. Alur Publik & Pemilihan Kamar
1. Pengunjung membuka halaman utama (`/`) atau katalog kamar (`/kamar`).
2. Sistem membaca data kamar dan tabel `tenancies` aktif dari PostgreSQL secara real-time untuk menghitung jumlah penghuni di tiap kamar:
   - **`0/2` (Tersedia Kosong):** Kamar kosong penuh, dapat dipesan oleh calon penghuni baru.
   - **`1/2` (Tersedia 1 Slot):** Kamar sudah ditempati 1 orang dan masih terbuka 1 slot lagi untuk teman sekamar.
   - **`2/2` (Penuh):** Kamar sudah terisi penuh dan tidak dapat dipesan.
3. Pengunjung mengklik detail kamar (`/kamar/[kode]`) untuk melihat foto, luas, lantai, fasilitas, tarif sewa (Rp 5.000.000/semester atau Rp 2.500.000 per siklus 3 bulan), lalu mengklik **Ajukan Reservasi**.

### 5.2. Alur Pendaftaran Akun, Login & Lupa Kata Sandi
1. **Pendaftaran (`/daftar`):** Pengguna mengisi nama lengkap, email, nomor WhatsApp, dan kata sandi. Password di-hash menggunakan `bcryptjs` sebelum disimpan ke tabel `users` dengan role awal `CALON_PENGHUNI`.
2. **Login (`/login`):** Sistem memverifikasi kredensial melalui NextAuth v5. Setelah login berhasil, sistem otomatis mengarahkan pengguna ke dashboard sesuai rolenya (`/calon/dashboard`, `/penghuni/dashboard`, `/pengelola/dashboard`, `/keuangan/dashboard`, atau `/admin/dashboard`).
3. **Lupa Kata Sandi (`/lupa-password`):** Pengguna memasukkan email akun. Sistem mencatat permintaan reset di log dan langsung menyediakan tombol **WhatsApp Admin / Ibu Yulastri (`0813-7432-9562`)** dengan pesan otomatis agar reset kata sandi diverifikasi secara aman tanpa risiko penyalahgunaan email.

### 5.3. Alur Reservasi Kamar Calon Penghuni
1. Calon Penghuni membuka form reservasi (`/reservasi/[kodeKamar]`).
2. Calon Penghuni mengisi data diri, rencana tanggal masuk (*check-in*), durasi sewa (1 semester / 6 bulan), dan mengunggah foto/scan KTP.
3. Sistem memvalidasi apakah slot kamar masih tersedia (`occupied < 2`), kemudian menyimpan data ke tabel `reservations` dengan status **`PENDING_REVIEW`** (Menunggu Verifikasi Pengelola).
4. Calon Penghuni dapat memantau progres pengajuannya melalui timeline 4 tahap di `/calon/dashboard`:
   - Tahap 1: Pengajuan Reservasi
   - Tahap 2: Verifikasi Berkas Pengelola
   - Tahap 3: Pembayaran (Batas 1×24 Jam)
   - Tahap 4: Lunas & Siap Check-in

### 5.4. Alur Verifikasi Reservasi oleh Pengelola
1. Pengelola membuka menu `/pengelola/reservasi` dan melihat daftar pengajuan berstatus `PENDING_REVIEW`.
2. Pengelola memeriksa data calon penghuni dan foto KTP (`/api/ktp/view`).
3. Pengelola memilih aksi:
   - **Setujui (`APPROVED`):** Sistem otomatis menerbitkan **Invoice Pembayaran Awal** di tabel `invoices` dengan batas waktu 24 jam, mengunci slot kamar sementara, dan menampilkan tombol bayar Midtrans pada dashboard Calon Penghuni.
   - **Tolak (`REJECTED`):** Pengelola mengisi alasan penolakan, slot kamar kembali terbuka untuk calon lain.

### 5.5. Alur Pembayaran Otomatis Terintegrasi Midtrans (BRI VA & QRIS)
Seluruh pembayaran di sistem Kos Omi (**Reservasi Awal**, **Tagihan Sewa Penghuni**, dan **Donasi Iuran Duka Cita**) menggunakan alur terpadu Midtrans sebagai berikut:

1. **Inisiasi Transaksi (Server Action):**
   - Saat pengguna mengklik **Bayar via Midtrans (BRI VA & QRIS)**, backend memanggil `paymentGateway.createSnapTransaction()` (`src/backend/lib/payment/gateway.ts`).
   - Backend mengirim request `POST` terautentikasi (*Basic Auth Server Key*) ke Midtrans Snap API dengan parameter:
     - `transaction_details`: `order_id` unik (contoh: `INV-202612-17-5135` atau `DON-...`) & `gross_amount`.
     - `customer_details`: nama, email, dan nomor telepon pengguna.
     - `enabled_payments: ['bri_va', 'other_qris']` — membatasi kanal resmi hanya **Bank BRI Virtual Account** dan **QRIS**.
2. **Tampilan Popup Midtrans Snap:**
   - Midtrans mengembalikan `snap_token` dan `redirect_url`.
   - Frontend membuka popup `window.snap.pay(snapToken)` (dengan fallback tab baru `redirectUrl`).
   - Pengguna memilih **Bank BRI** (muncul Nomor Virtual Account BRI) atau **QRIS** (muncul Kode QR dinamis resmi Midtrans).
3. **Verifikasi Otomatis 2 Lapis (Webhook & Core API):**
   - **Lapis 1 — Midtrans Webhook (`POST /api/webhooks/midtrans`):** Begitu pembayaran selesai, server Midtrans mengirim notifikasi JSON ke endpoint webhook Kos Omi. Backend memverifikasi keaslian pesan menggunakan **SHA-512 Signature Key** (`SHA512(order_id + status_code + gross_amount + server_key)`), mengecek idempotensi agar tidak tercatat ganda, lalu otomatis mengubah status tagihan menjadi **`LUNAS` / `SETTLEMENT`**, mencatat transaksi ke laporan **Keuangan**, dan menambah log notifikasi.
   - **Lapis 2 — Verifikasi Langsung Core API (`Cek Status Lunas`):** Pengguna juga dapat menekan tombol **Cek Status Lunas** yang langsung memeriksa status transaksi ke Midtrans Core API (`/v2/{order_id}/status`) sehingga pembaruan status langsung tampil seketika di layar.
4. **Kuitansi Resmi:** Setelah status `LUNAS`, pengguna dapat membuka dan mencetak/unduh kuitansi pembayaran dalam format PDF (`window.print()`).

### 5.6. Alur Check-in & Check-out Penghuni
1. **Check-in (`/pengelola/checkin`):**
   - Calon penghuni yang reservasi awalnya sudah berstatus **`PAID` (Lunas)** muncul di daftar Siap Check-in.
   - Pengelola mengonfirmasi penyerahan kunci dan tanggal masuk aktual.
   - Sistem secara otomatis:
     - Mengubah status reservasi menjadi `CHECKED_IN`.
     - Membuat data kontrak aktif di tabel `tenancies` (`status: AKTIF`, tanggal masuk, dan masa kontrak 6 bulan).
     - Mengubah role akun pengguna secara otomatis dari **`CALON_PENGHUNI` menjadi `PENGHUNI`**.
     - Memperbarui okupansi kamar (`1/2` atau `2/2`) dan mengirim log notifikasi selamat datang.
2. **Check-out (`/pengelola/checkout`):**
   - Saat masa sewa berakhir atau penghuni keluar, Pengelola memproses Check-out.
   - Status kontrak di `tenancies` berubah menjadi `SELESAI`, okupansi kamar otomatis berkurang sehingga slot kamar langsung tersedia kembali di katalog publik `/kamar`.

### 5.7. Alur Penghuni Aktif, Siklus Sewa 3-Bulanan & Perpanjangan Waktu (Tempo)
1. **Dashboard Penghuni (`/penghuni/dashboard`):** Menampilkan informasi kamar yang ditempati, status tagihan periode berjalan, tombol cepat **Bayar Tagihan Sekarang** (Midtrans BRI VA & QRIS), serta banner pengumuman duka cita jika ada.
2. **Jadwal Sewa 3-Bulanan (`/penghuni/tagihan`):**
   - Sistem menghitung jatuh tempo setiap 3 bulan berdasarkan tanggal masuk kamar (`check_in_date`).
   - Status jadwal tampil otomatis: `Aktif`, `Segera Jatuh Tempo`, `Perpanjangan Waktu Aktif`, `Terlambat`, atau `Wajib Konfirmasi Ibu Kos`.
3. **Pengajuan Perpanjangan Waktu (Batas Maksimal 7 Hari):**
   - Jika penghuni berhalangan membayar tepat waktu, penghuni dapat mengajukan perpanjangan waktu (**1 sampai maksimal 7 hari**) disertai alasan.
   - Apabila melewati batas maksimal **7 hari**, sistem otomatis menaikkan status menjadi **`WAJIB_KONFIRMASI_IBU_KOS`** dan menampilkan tombol WhatsApp langsung ke Ibu Kos (Ibu Yulastri) untuk konfirmasi kendala.
4. **Riwayat & Kuitansi (`/penghuni/riwayat` & `/penghuni/tagihan/[id]`):** Penghuni dapat memfilter seluruh tagihan berdasarkan status/tahun dan mencetak kuitansi resmi.

### 5.8. Alur Pengumuman & Donasi Iuran Duka Cita Sukarela via Midtrans
1. Bagian Keuangan / Pengelola menerbitkan pengumuman duka cita dari menu `/keuangan/transaksi`.
2. Pengumuman otomatis muncul sebagai banner di halaman Dashboard seluruh Penghuni Aktif (`SocialDonationBanner`).
3. Penghuni yang ingin berpartisipasi mengklik **Ikut Berdonasi**, memilih nominal seikhlasnya (mulai Rp 1.000, tersedia pilihan cepat Rp 2.000 / Rp 5.000 / Rp 10.000 / Rp 20.000) dan mengisi ucapan duka cita.
4. Penghuni mengklik **Bayar Donasi via Midtrans (BRI VA & QRIS)** → sistem menerbitkan transaksi Midtrans dengan kode `DON-...`.
5. Setelah dibayar, webhook Midtrans / tombol **Cek Status Donasi** otomatis mencatat sumbangan ke daftar **Iuran Duka Cita & Transaksi Keuangan** beserta log notifikasi.

### 5.9. Alur Bagian Keuangan & Admin Sistem
1. **Keuangan (`/keuangan/*`):**
   - Memantau total pemasukan, transaksi lunas Midtrans, dan daftar tagihan penghuni.
   - Mengubah tanggal masuk kamar bila diperlukan (siklus jatuh tempo 3-bulanan langsung terhitung ulang otomatis).
   - Mengirim pengingat tagihan per kamar maupun serentak via WhatsApp.
   - Mengekspor laporan keuangan (`/api/reports/export`).
2. **Admin (`/admin/*`):**
   - Menambah, mengubah, menonaktifkan, atau mengatur role akun pengguna (`/admin/pengguna`).
   - Memantau seluruh jejak aktivitas sistem secara kronologis di `/admin/log-aktivitas`.
   - Memantau riwayat pengiriman notifikasi di `/admin/notifikasi` dan mengelola profil/pengaturan kos di `/admin/pengaturan`.

---

## 6. Diagram Alur Utama Sistem (Flowchart Ringkas)

```text
[Pengunjung]
     │
     ▼
Pilih Kamar di Katalog (/kamar) ──► Cek Slot Real-time (0/2 atau 1/2)
     │
     ▼
Daftar / Login (/daftar, /login) ──► Role: CALON_PENGHUNI
     │
     ▼
Ajukan Reservasi + Upload KTP (/reservasi/[kode]) ──► Status: PENDING_REVIEW
     │
     ▼
Verifikasi oleh PENGELOLA (/pengelola/reservasi)
     ├── Ditolak ──► Status: REJECTED (Slot kamar kembali tersedia)
     └── Disetujui ──► Status: APPROVED + Terbit Invoice (Batas 24 Jam)
                           │
                           ▼
            Bayar via Midtrans Snap (BRI VA / QRIS)
                           │
                           ▼
       Verifikasi Otomatis (Webhook SHA-512 / Core API)
                           │
                           ▼
      Status: PAID / LUNAS ──► Tercatat Otomatis di KEUANGAN
                           │
                           ▼
         Proses Check-in oleh PENGELOLA (/pengelola/checkin)
                           │
                           ▼
   Role otomatis berubah: PENGHUNI + Kontrak Aktif (Siklus 3-Bulanan)
                           │
                           ├──► Tagihan Sewa Berkala ──► Bayar Midtrans (BRI VA / QRIS)
                           ├──► Kendala Bayar ──► Ajukan Tempo (1-7 Hari) / Konfirmasi Ibu Kos
                           ├──► Pengumuman Duka Cita ──► Donasi Sukarela via Midtrans
                           └──► Selesai Masa Sewa ──► Check-out (Slot kamar terbuka lagi)
```

---

## 7. Tahapan Proses Pembuatan Sistem dari Awal sampai Finish (SDLC)

1. **Tahap 1 — Analisis Kebutuhan & Perancangan Proses Bisnis:**
   - Mengidentifikasi kebutuhan operasional Kos Omi Sungai Bangek (kapasitas 2 orang/kamar, siklus sewa 3-bulanan/semester, batas tempo 7 hari, pembayaran resmi Bank BRI & QRIS, serta iuran duka cita sukarela).
   - Menentukan 5 peran pengguna (`CALON_PENGHUNI`, `PENGHUNI`, `PENGELOLA`, `KEUANGAN`, `ADMIN`) beserta batasan hak aksesnya.
2. **Tahap 2 — Perancangan Database & Arsitektur Sistem:**
   - Merancang 9 tabel relasional PostgreSQL menggunakan Drizzle ORM (`src/backend/db/schema.ts`) dan menghubungkannya ke cloud database **Neon PostgreSQL**.
   - Merancang struktur folder modular Next.js App Router (`src/app`, `src/frontend/components`, `src/backend/actions`, `src/backend/lib`, `src/backend/server`).
3. **Tahap 3 — Implementasi Autentikasi & Portal 5 Role:**
   - Membangun autentikasi NextAuth v5 dengan hashing `bcryptjs`, middleware proteksi rute berbasis role, serta alur lupa password via WhatsApp Admin.
   - Mengembangkan halaman publik, portal Calon Penghuni, portal Penghuni Aktif, portal Pengelola, portal Keuangan, dan portal Admin.
4. **Tahap 4 — Integrasi Payment Gateway Midtrans:**
   - Membangun adapter `MidtransGateway` (`src/backend/lib/payment/gateway.ts`) dengan pembatasan kanal resmi `['bri_va', 'other_qris']`.
   - Membangun endpoint webhook `/api/webhooks/midtrans` dengan validasi **SHA-512 Signature** dan proteksi idempotensi.
   - Menghubungkan seluruh titik pembayaran sistem (Reservasi Awal, Tagihan Sewa di Dashboard/Daftar/Detail, serta Donasi Iuran Duka Cita) ke Midtrans Snap & Core API.
5. **Tahap 5 — Pengujian & Validasi Kualitas (Testing):**
   - **TypeScript Strict Check:** `tsc --noEmit --noUnusedLocals --noUnusedParameters` → **0 error, 0 warning**.
   - **Unit & Black-Box Testing (Vitest):** **5 file pengujian, 30/30 skenario lulus**, meliputi:
     - `midtrans-signature.test.ts` (validasi keamanan signature SHA-512 Midtrans)
     - `room-status-transition.test.ts` (transisi status & kapasitas kamar)
     - `billing-calculation.test.ts` (perhitungan jatuh tempo & keterlambatan tagihan)
     - `blackbox-system.test.ts` (pengujian black-box fitur utama, metode pembayaran BRI & QRIS, batas tempo 1–7 hari)
     - `five-roles-sync.test.ts` (simulasi end-to-end 5 role: Daftar → Reservasi → Bayar → Check-in → Check-out)
   - **Pengujian Transaksi Live Midtrans Sandbox:** Verifikasi langsung penerbitan Nomor VA Bank BRI, kode QRIS dinamis, pelunasan via Simulator Midtrans, hingga status otomatis berubah menjadi `LUNAS` di sistem.
6. **Tahap 6 — Deployment ke Cloud (Finish / Go-Live):**
   - Sinkronisasi kode sumber ke repositori GitHub (`citraiqhlim77-sudo/kos_omi`).
   - Deployment aplikasi ke **Railway Cloud** (`https://kosomi-production.up.railway.app`) dengan seluruh konfigurasi *Environment Variables* (`DATABASE_URL`, `AUTH_SECRET`, `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`, `NEXT_PUBLIC_APP_URL`).
   - Sistem aktif online 24 jam dan siap digunakan untuk demonstrasi maupun operasional nyata (dengan pergantian kunci Midtrans Sandbox ke Production saat transaksi uang asli diaktifkan).

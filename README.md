# Sistem Pengaduan Disdukcapil Kota Pontianak (Mode Host Lokal / Intranet)

Aplikasi web portal pengaduan layanan Administrasi Kependudukan (Adminduk) untuk **Dinas Kependudukan dan Pencatatan Sipil (Disdukcapil) Kota Pontianak** yang berjalan **100% lokal di jaringan kantor (LAN/Intranet)** menggunakan **Node.js** dan **SQLite** — tanpa dependensi cloud maupun paket npm eksternal.

---

## Arsitektur Lokal (100% Offline & Intranet-Ready)

- **Server Host (`server/app.mjs` & `server/router.mjs`)**: Server HTTP native Node.js (zero npm dependencies) yang melayani aset statis (`dist/`) sekaligus seluruh REST API (`/api/*`) dengan header keamanan ketat (`Content-Security-Policy` murni `'self'`, anti-clickjacking, anti-MIME sniffing, dan validasi CSRF same-origin).
- **Database Lokal (`server/db.mjs`)**: **SQLite (`node:sqlite`, mode WAL)** tersimpan di `data/portal.db` pada komputer host — cepat, stabil, mendukung akses banyak komputer loket bersamaan, dan tidak perlu menginstall database server terpisah atau Docker.
- **Autentikasi, Daftar Akun, RBAC & Keamanan Login (`server/security.mjs`)**:
  - 5 peran: **Admin** (akun tunggal bawaan, masuk langsung dengan kata sandi Admin) serta 4 divisi operasional (**Petugas Loket**, **Kabid**, **Sekretaris Dinas**, dan **Kepala Dinas**).
  - **Daftar Akun (Sign Up) dengan Kata Sandi Pribadi**: Petugas di 4 divisi operasional mendaftar menggunakan nama lengkap (username) dan kata sandi pribadi (minimal 4 karakter, disertai pengingat agar memilih kata sandi yang mudah diingat).
  - **Keunikan Global & Kuota Divisi**: Satu username hanya boleh terdaftar pada satu divisi saja. Batas kuota akun per divisi: **Petugas Loket** (multi akun), **Kabid** (maks. 3 akun), **Sekretaris Dinas** (maks. 1 akun), dan **Kepala Dinas** (maks. 1 akun).
  - **Manajemen Akun Lengkap oleh Admin (`Peran & Akun`)**: Admin dapat menambah akun, mengedit nama, memindahkan divisi, menonaktifkan/mengaktifkan akun maupun divisi, mengeluarkan sesi aktif secara paksa, menghapus akun, mereset kata sandi, serta mengecek kata sandi akun terdaftar melalui brankas terenkripsi `AES-256-GCM` (`data/.vault.key`, khusus Admin).
  - **Fitur Lupa Akun Terpadu (`POST /api/forgot-account`)**: Menggabungkan bantuan lupa username dan lupa kata sandi di halaman masuk; pengguna cukup mengisi **Atas Nama** dan server langsung mengirim notifikasi ke email terdaftar pada unit **Admin** (dilengkapi proteksi *rate limit* anti-spam).
  - **Panel Status Akun (Semua Peran)**: Tersedia untuk seluruh peran guna memantau akun mana yang sedang aktif (login) dan tidak aktif secara real-time, lengkap dengan ringkasan per divisi dan pembaruan otomatis.
  - Password diverifikasi menggunakan `crypto.scrypt` dengan salt acak dan perbandingan *constant-time*.
  - Sesi memakai **HttpOnly cookie** terverifikasi di tabel `sessions`, mendukung fitur **Tetap masuk di perangkat ini** (cookie persisten 30 hari dengan pembaruan otomatis/*sliding renewal* & sinkronisasi logout lintas tab).
  - **CAPTCHA SVG Lokal Offline** (dibuat & diverifikasi di server lokal tanpa internet) + **rate-limit & lockout login persisten di sisi server**.
- **Penyimpanan Lampiran Privat (`server/storage.mjs`)**:
  - Validasi keamanan 10 lapis di browser + validasi ulang ekstensi, ukuran (maks. 5 MB), dan *magic bytes* di server.
  - File disimpan di `data/attachments/` (**di luar folder publik `dist/`**) dan hanya dapat diakses lewat endpoint terautentikasi `/api/attachments/:id`.
- **Statistik & Analisis Pengaduan (`js/statistics.js`)**:
  - Filter periode lengkap: **Minggu Ini** (Senin–Minggu), **Bulan Ini**, **7 Hari**, **30 Hari**, **Tahun Ini**, **Semua Waktu**, serta **Arsip Bulan (`YYYY-MM`)**.
  - Peringkat keluhan paling sering dikeluhkan (#1–#9) lengkap dengan persentase, tren perubahan dibanding periode sebelumnya, grafik tren SVG offline, kinerja unit penangan, kepadatan jam loket, rekap alasan sanggahan, serta **Ekspor Laporan CSV** (UTF-8 BOM).
- **Notifikasi Email Opsional (`server/mailer.mjs`)**:
  - Default `EMAIL_ENABLED=false` untuk mode intranet offline penuh; dapat diaktifkan (`EMAIL_ENABLED=true`) menggunakan **Gmail SMTP resmi** (`GMAIL_USER` + `GMAIL_APP_PASSWORD`, direkomendasikan agar lolos SPF/DKIM/DMARC dan langsung masuk Kotak Masuk Utama), SMTP internal kantor, atau Brevo/Resend dengan domain kustom terverifikasi.
  - Mendukung pendaftaran email per unit: **Admin** (menerima notifikasi **Lupa Akun**), serta **Kabid**, **Sekretaris Dinas**, dan **Kepala Dinas** (menerima notifikasi tiket baru, eskalasi, dan sanggahan).

---

## Prasyarat

- **Node.js `>= 22.5.0`** (memiliki modul `node:sqlite` bawaan; tidak perlu `npm install`).

---

## Menjalankan Komputer Ini Sebagai Host

1. **Siapkan `.env.local`** (salin dari `.env.example` jika belum ada):
   ```powershell
   Copy-Item .env.example .env.local
   ```
   Sesuaikan port (`LOCAL_PORT=3000`), pengaturan CAPTCHA (`LOCAL_CAPTCHA_REQUIRED=true`), dan kata sandi awal 5 peran (`ROLE_PASSWORD_*`) di `.env.local`.

2. **Jalankan server host lokal**:
   ```bash
   npm start
   ```
   *(Atau `npm run dev` — keduanya otomatis membangun `dist/`, menginisialisasi database SQLite di `data/portal.db`, dan menampilkan alamat akses lokal + alamat IP LAN komputer host.)*

3. **Akses dari browser**:
   - **Di komputer host sendiri**: `http://localhost:3000`
   - **Dari komputer / HP lain di jaringan LAN / Wi-Fi kantor yang sama**: `http://<IP-LAN-HOST>:3000` (alamat IP otomatis dicetak di terminal saat server menyala).

### Membuka Akses LAN di Windows Firewall (Jika Diperlukan)

Agar komputer lain di jaringan kantor dapat mengakses port `3000` pada komputer host Windows, jalankan perintah berikut **satu kali** di PowerShell (Run as Administrator) — khusus untuk profil jaringan **Private**:

```powershell
New-NetFirewallRule -DisplayName "Portal Pengaduan Disdukcapil (LAN 3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
```

---

## Perintah Operasional Penting

| Perintah | Fungsi |
|---|---|
| `npm start` | Membangun `dist/` dan menjalankan server host lokal (`0.0.0.0:3000`) |
| `npm run build` | Hanya membangun ulang aset statis ke folder `dist/` |
| `npm run seed:demo` | Mengisi 3 data masyarakat & 3 tiket contoh (aman dijalankan berulang / idempoten) |
| `npm run set-password -- <peran> <sandi_baru>` | Mengubah kata sandi peran (`admin`, `petugas`, `kabid`, `sekretaris`, `kadin`) & mencabut sesi lama |
| `npm run backup` | Membuat backup aman *online snapshot* database (`VACUUM INTO`), kunci brankas `.vault.key`, & seluruh lampiran ke `backups/backup-YYYYMMDD-HHMMSS/` |

---

## Struktur Proyek

```text
.
├── server/
│   ├── app.mjs           # Entrypoint server HTTP host lokal, CSP lokal, & graceful shutdown
│   ├── config.mjs        # Pembaca .env.local, path data/lampiran, & deteksi IP LAN
│   ├── db.mjs            # Inisialisasi SQLite (WAL), skema tabel, guard login & device activity
│   ├── mailer.mjs        # Modul notifikasi email opsional (default nonaktif pada mode intranet)
│   ├── router.mjs        # Seluruh endpoint REST API lokal, kuota divisi, status akun, & RBAC
│   └── security.mjs      # scrypt hashing, AES-256-GCM vault khusus Admin, HttpOnly cookie, CAPTCHA SVG offline, CSRF
├── scripts/
│   ├── build.mjs         # Bundler aset statis lokal ke dist/
│   ├── dev-server.mjs    # Launcher dev/host lokal
│   ├── seed-demo.mjs     # Pengisi data contoh untuk uji coba / demo
│   ├── set-password.mjs  # Utilitas CLI ganti kata sandi peran
│   └── backup.mjs        # Utilitas CLI backup database, .vault.key, & lampiran
├── css/                  # Stylesheet antarmuka (tanpa Google Fonts eksternal)
├── js/                   # Logika frontend (100% memanggil /api/* lokal)
├── data/                 # (Gitignored) Database SQLite (portal.db), kunci brankas (.vault.key), & lampiran (attachments/)
├── backups/              # (Gitignored) Hasil backup harian
├── index.html            # Halaman masuk & daftar akun (dengan CAPTCHA SVG lokal)
├── pengaduan.html        # Halaman utama dashboard pengaduan, statistik, status akun, & kelola peran/akun
└── .env.example          # Template konfigurasi host lokal
```

---

## Catatan Keamanan Operasional Kantor

- Segera ubah kata sandi bawaan 5 peran menggunakan `npm run set-password -- <peran> <sandi_baru>` sebelum pemakaian resmi.
- Jangan mengaktifkan *port forwarding* ke internet pada router kantor agar portal tetap eksklusif di jaringan lokal.
- Jadwalkan `npm run backup` secara rutin (misalnya lewat Windows Task Scheduler setiap sore) dan salin folder `backups/` ke media cadangan kantor.

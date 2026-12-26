# Sistem Pengaduan Disdukcapil Kota Pontianak

Aplikasi web portal pengaduan layanan Administrasi Kependudukan (Adminduk) untuk **Dinas Kependudukan dan Pencatatan Sipil (Disdukcapil) Kota Pontianak**.

Dibangun menggunakan **HTML, CSS, Vanilla JavaScript, dan Node.js / Vercel Serverless Functions** tanpa dependensi npm eksternal (*zero runtime dependencies*), terintegrasi dengan **Supabase** (Auth, PostgreSQL + RLS, Private Storage) dan proteksi **Google reCAPTCHA v2**.

---

## Fitur Utama

- **Autentikasi Berbasis Peran (RBAC)**
  - Mendukung 5 peran: **Petugas Loket**, **Kabid**, **Sekretaris Dinas**, **Kepala Dinas**, dan **Admin**.
  - Verifikasi **Google reCAPTCHA v2** di sisi server (`POST /api/login`) termasuk pemeriksaan hostname sebelum meneruskan autentikasi ke Supabase Auth.
  - Perlindungan *login guard* (batas percobaan gagal + *lockout* bertahap) dan opsi sesi persisten (*Tetap masuk di perangkat ini*).
- **Manajemen & Eskalasi Tiket Pengaduan**
  - Pembuatan tiket dengan penomoran otomatis (`TK-YYYY-NNN`), 9 kategori layanan Adminduk (Dafduk, Capil, PIAK, Sekretariat, Umum), dan rekomendasi unit penangan otomatis.
  - Pelacakan status tiket (`Proses`, `Selesai`), indikator tiket **Belum Dibuka** per unit, catatan tindak lanjut, serta alur eskalasi berjenjang (`Kabid` → `Sekretaris Dinas` → `Kepala Dinas`).
  - Mekanisme **Sanggahan** atas penyelesaian tiket (maksimal 1 sanggahan per tiket) beserta riwayat log aktivitas lengkap.
- **Basis Data Masyarakat (Lookup NIK)**
  - Validasi NIK 16 digit, pencarian data pelapor otomatis berdasarkan NIK, peringatan kecocokan nama/nomor HP, dan pengelolaan data masyarakat.
- **Upload Lampiran dengan Validasi Keamanan Berlapis**
  - Mendukung format `JPG`, `PNG`, `WebP`, `PDF`, dan `DOCX` (maks. 5 MB/file, 10 MB total, maks. 3 file per tiket/sanggahan).
  - Pemeriksaan nama file (anti ekstensi ganda, *null-byte*, *path traversal*, dan Unicode BiDi/RTL spoofing), validasi *magic bytes*, pemindaian *embedded executable* & skrip/polyglot, inspeksi struktur JPEG/PNG/WebP/PDF/DOCX, sanitasi gambar via *Canvas re-encode* (CDR) untuk menghapus EXIF/metadata, hashing SHA-256, dan penyimpanan di **Supabase Private Storage**.
- **Notifikasi Email Otomatis per Unit**
  - Pengelolaan daftar email penerima untuk unit `Kabid`, `Sekretaris Dinas`, dan `Kepala Dinas` dengan aturan ketat **1 email hanya untuk 1 unit**.
  - Pengiriman email otomatis via `/api/notify-email` untuk tiket baru, eskalasi, sanggahan, dan tes koneksi email (mendukung **Gmail SMTP / SMTP kustom**, **Brevo API**, atau **Resend API** secara *native* di Node.js).
- **Pemantauan Aktivitas Perangkat & Pengelolaan Peran (Admin)**
  - Pemantauan perangkat aktif/online, OS, browser, resolusi layar, halaman terakhir, dan riwayat sesi melalui `/api/device-activity`.
  - Pengaktifan/penonaktifan peran non-admin secara langsung dari panel Admin.

---

## Struktur Proyek

```text
.
├── api/
│   ├── _lib/
│   │   └── mailer.mjs          # Client SMTP (TLS/STARTTLS), Brevo & Resend native Node.js
│   ├── device-activity.mjs     # Endpoint POST /api/device-activity (pelacakan perangkat)
│   ├── login.mjs               # Endpoint POST /api/login (verifikasi reCAPTCHA v2 + Supabase Auth)
│   └── notify-email.mjs        # Endpoint GET/POST /api/notify-email (notifikasi & tes email)
├── css/
│   ├── base.css                # Gaya dasar & variabel tema
│   ├── login.css               # Gaya halaman login
│   └── pengaduan.css           # Gaya dashboard & manajemen pengaduan
├── js/
│   ├── attachments.js          # Validasi keamanan file, CDR gambar, & Supabase Private Storage
│   ├── auth.js                 # Logika login, reCAPTCHA widget, dan manajemen sesi halaman masuk
│   ├── data.js                 # Layer data Supabase (roles, citizens, complaints, emails, devices)
│   ├── device-tracker.js       # Pelacak kehadiran & heartbeat perangkat di browser
│   ├── pengaduan.js            # Logika utama dashboard, tiket, eskalasi, sanggahan & panel admin
│   └── supabase-client.js      # Inisialisasi Supabase client & penyimpanan sesi adaptif
├── scripts/
│   ├── build.mjs               # Build aset statis ke dist/ dan generate js/env-config.js
│   └── dev-server.mjs          # Server pengembangan lokal (aset statis + seluruh endpoint /api/*)
├── index.html                  # Halaman masuk (Login)
├── pengaduan.html              # Halaman utama dashboard pengaduan
├── logo.png                    # Logo instansi
├── IconApp.png                 # Ikon aplikasi
├── .env.example                # Template environment variables
├── package.json                # Konfigurasi proyek & skrip npm
└── vercel.json                 # Konfigurasi build, cache, dan security headers (CSP) di Vercel
```

---

## Prasyarat

- **Node.js `>= 18`** (tidak perlu menjalankan `npm install` karena proyek tidak memiliki dependensi eksternal).
- Proyek **Supabase** dengan Auth, PostgreSQL (RLS aktif), dan Private Storage Bucket (`pengaduan-attachments`).
- Kunci **Google reCAPTCHA v2** (*"I'm not a robot" Checkbox*).
- *(Opsional)* Kredensial layanan email (**Gmail App Password**, **SMTP**, **Brevo API**, atau **Resend API**) untuk fitur notifikasi email otomatis.

### Kebutuhan Skema Supabase

Agar aplikasi berjalan penuh, proyek Supabase Anda perlu menyediakan:

- **Tabel PostgreSQL**: `portal_roles`, `citizens`, `complaints`, `complaint_attachments`, `unit_notification_emails`, dan `device_activity`.
- **Fungsi RPC**: `record_device_activity(...)` untuk pencatatan aktivitas perangkat dari `/api/device-activity`.
- **Storage Bucket (Private)**: `pengaduan-attachments` (dapat disesuaikan via `SUPABASE_STORAGE_BUCKET`).
- **Akun Supabase Auth** untuk 5 peran dengan klaim `app_metadata.portal_role` (`admin`, `petugas`, `kabid`, `sekretaris`, `kadin`):
  - `admin@pengaduan.disdukcapil.id`
  - `petugas@pengaduan.disdukcapil.id`
  - `kabid@pengaduan.disdukcapil.id`
  - `sekretaris@pengaduan.disdukcapil.id`
  - `kadin@pengaduan.disdukcapil.id`

---

## Konfigurasi Environment Variables

Salin `.env.example` menjadi `.env.local` untuk pengembangan lokal, atau atur variabel berikut di **Vercel Project Settings → Environment Variables**:

| Variable | Sifat | Wajib | Keterangan |
|---|---|---|---|
| `SUPABASE_URL` | Publik | Ya | URL proyek Supabase (`https://<ref>.supabase.co`) |
| `SUPABASE_PUBLISHABLE_KEY` | Publik | Ya | Supabase Publishable Key (`sb_publishable_...`) |
| `SUPABASE_STORAGE_BUCKET` | Publik | Opsional | Nama private bucket lampiran (default: `pengaduan-attachments`) |
| `RECAPTCHA_SITE_KEY` | Publik | Ya | Site Key Google reCAPTCHA v2 |
| `RECAPTCHA_SECRET_KEY` | **Rahasia (Server-only)** | Ya | Secret Key Google reCAPTCHA v2 (hanya dibaca di `api/login.mjs`) |
| `RECAPTCHA_ALLOWED_HOSTNAMES` | Server-only | Opsional | Daftar hostname tambahan (dipisah koma) untuk verifikasi reCAPTCHA |
| `GMAIL_USER` | **Rahasia (Server-only)** | Opsional | Alamat Gmail pengirim notifikasi (Opsi 1: Gmail SMTP) |
| `GMAIL_APP_PASSWORD` | **Rahasia (Server-only)** | Opsional | Google App Password 16 digit (Opsi 1: Gmail SMTP) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | **Rahasia (Server-only)** | Opsional | Konfigurasi server SMTP kustom (Opsi 2) |
| `BREVO_API_KEY` | **Rahasia (Server-only)** | Opsional | API Key Brevo untuk pengiriman email via HTTP API (Opsi 3) |
| `RESEND_API_KEY` | **Rahasia (Server-only)** | Opsional | API Key Resend untuk pengiriman email via HTTP API (Opsi 3) |
| `EMAIL_FROM` | Server-only | Opsional | Alamat email pengirim (wajib jika memakai Brevo/Resend) |
| `EMAIL_FROM_NAME` | Server-only | Opsional | Nama tampilan pengirim (default: `Portal Pengaduan Disdukcapil`) |
| `APP_BASE_URL` | Server-only | Opsional | URL dasar portal untuk tombol tautan di dalam email notifikasi |

---

## Pengembangan Lokal

1. **Salin template environment**:
   ```bash
   cp .env.example .env.local
   ```
   *(Di Windows PowerShell: `Copy-Item .env.example .env.local`)*

2. **Isi variabel pada `.env.local`**:
   - Masukkan `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, dan `SUPABASE_STORAGE_BUCKET`.
   - Untuk pengujian lokal cepat, Anda dapat menggunakan *test keys* resmi Google reCAPTCHA v2 yang tercantum di `.env.example`.
   - Untuk produksi, buat key di [Google reCAPTCHA Admin Console](https://www.google.com/recaptcha/admin/create) (**Challenge v2 → Checkbox**) dan daftarkan domain `localhost`, `127.0.0.1`, serta domain Vercel Anda.

3. **Jalankan server pengembangan lokal**:
   ```bash
   npm run dev
   ```
   Perintah ini otomatis menjalankan `scripts/build.mjs` (menghasilkan `dist/` dan `js/env-config.js`), melayani aset statis, serta mengaktifkan endpoint `/api/login`, `/api/notify-email`, dan `/api/device-activity` di `http://localhost:3000`.

   *(Alternatif: jalankan `npx vercel dev` jika menggunakan Vercel CLI.)*

> **Catatan:** Jangan membuka `index.html` secara langsung lewat `file://` atau static server biasa seperti `npx serve dist`, karena verifikasi login reCAPTCHA, notifikasi email, dan pelacakan perangkat membutuhkan endpoint `/api/*`.

---

## Build & Deploy ke Vercel

### Build Manual

```bash
npm run build
```

Output siap saji akan dibuat di folder `dist/`.

### Deploy via Vercel CLI

```bash
npx vercel --prod
```

### Deploy via GitHub

1. Hubungkan repositori ini ke proyek baru di **Vercel Dashboard**.
2. Konfigurasi build sudah otomatis dibaca dari `vercel.json` (`buildCommand: "node scripts/build.mjs"`, `outputDirectory: "dist"`).
3. Tambahkan seluruh Environment Variables wajib di **Vercel Project Settings → Environment Variables**, lalu lakukan deploy.

---

## Catatan Keamanan

- Variabel rahasia (`RECAPTCHA_SECRET_KEY`, kredensial SMTP/Gmail/Brevo/Resend) **hanya dibaca oleh serverless function di `api/`** dan tidak pernah ditulis ke `dist/js/env-config.js`.
- File sensitif dan artefak build (`.env`, `.env.*`, `js/env-config.js`, `dist/`, `.vercel/`) sudah dikecualikan melalui `.gitignore` agar tidak pernah ikut ter-commit ke repositori.
- `vercel.json` menerapkan *security headers* termasuk `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, dan `Permissions-Policy`.

# Ebrystore

Platform multi-vendor social-commerce untuk **produk digital**, **jasa**, dan komunitas **Teras & Klip**, dibangun untuk pasar Indonesia dengan TanStack Start (SSR), React 19, TypeScript, dan Supabase.

## Pilar utama platform

- **Marketplace Produk Digital**: file bersama, stok unik per pembeli, kode/akun, serta produk **Reseller Otomatis** (white-label, fulfillment otomatis lewat supplier terintegrasi, auto-split profit, dan harga khusus reseller di produk resmi).
- **Layanan & Jasa Seller**: katalog jasa berbasis paket harga, add-on, estimasi durasi, batas respons, penugasan operator/seller, progres bertahap, revisi, dan ulasan pembeli.
- **Teras & Klip (Social Commerce)**: feed utas, video pendek, profil kreator publik (`/u/$handle`), verifikasi centang biru, tautan produk langsung, dan moderasi khusus melalui panel Social Super Admin.

## Peran pengguna

| Peran | Tanggung jawab |
|---|---|
| Customer | Membeli produk/jasa, menggunakan Saldo Ebrystore, mengunduh file, berinteraksi di Teras, chat toko, memberi ulasan, dan mengajukan refund |
| Seller | Mengelola katalog produk digital (termasuk katalog Reseller Otomatis bila diaktifkan admin), jasa, pesanan, chat pelanggan, performa toko, dan penarikan saldo (payout) |
| Operator | Mengerjakan pesanan jasa, melaporkan progres, dan mengunggah hasil |
| Support | Menangani komplain dan membantu proses refund |
| Finance | Memverifikasi pembayaran/top-up manual, menyetujui refund, dan memproses payout seller |
| Admin | Operasional harian: moderasi toko/produk/konten, penugasan, pengguna, supplier, dan laporan |
| Super Admin | Konfigurasi sistem terenkripsi, manajemen izin, audit keamanan, dan pengawasan lintas domain |

Seluruh pemeriksaan izin dan perhitungan harga akhir dijalankan di server dan ditegakkan oleh Row Level Security (RLS) di PostgreSQL.

## Alur transaksi

```text
Pilih produk/jasa -> Checkout (harga & promo/reseller dihitung server) -> Pesanan dibuat (idempoten)
    -> Pembayaran (SennPayy QRIS/Connect, ShopeePay SNAP, SumoPod, transfer manual, atau Saldo Ebrystore)
    -> Verifikasi webhook tervalidasi atau verifikasi finance
    -> Produk digital: entitlement/kode terbit otomatis (termasuk fulfillment supplier otomatis)
       Jasa: pesanan masuk antrean pengerjaan, progres, hasil, dan revisi
    -> Pesanan selesai -> Pendapatan dicatat di ledger toko -> Penarikan saldo (payout) ke rekening seller
```

## Fitur yang berjalan

- **Autentikasi & keamanan**: email/kata sandi, Google OAuth lewat Supabase Auth, gerbang portal admin terisolasi dengan cookie `HttpOnly`, rate limiting, dan audit log.
- **Katalog & etalase**: beranda marketplace, pencarian katalog, filter kategori, profil toko publik (`/toko/$slug`), ikuti toko, suka produk, rating, dan ulasan.
- **Pembayaran multi-jalur**: SennPayy API v1 (konfigurasi terenkripsi di pengaturan admin), ShopeePay SNAP Dynamic QR, fallback SumoPod, transfer manual + unggah bukti, serta **Saldo Ebrystore** (top-up QRIS/manual dengan ledger append-only).
- **Supplier & Reseller Otomatis**: integrasi katalog supplier dengan kalkulator margin, fulfillment instan lewat worker terjadwal, akses reseller per toko (Jalur 1: jual ulang di toko seller dengan auto-split profit; Jalur 2: harga khusus reseller untuk pembelian langsung produk resmi).
- **Keuangan & Payout Seller**: escrow/penahanan dana pesanan, ledger pendapatan seller, dan pengajuan pencairan saldo ke rekening seller dengan persetujuan finance.
- **Komunikasi & notifikasi**: chat realtime pembeli-seller (teks, lampiran media, lokasi), pusat notifikasi in-app realtime, email transaksional SMTP, notifikasi Telegram opsional, serta worker Firebase Push (FCM) terpisah.
- **Mobile & integrasi**: REST Mobile API v1 (`/api/v1/*`), shell Capacitor Android/iOS (`capacitor-shell/`), dan endpoint MCP untuk operasional admin.

## Teknologi

| Lapisan | Teknologi |
|---|---|
| Framework | TanStack Start (SSR) + Nitro (`node-server`) |
| Frontend | React 19, TanStack Router, TypeScript |
| UI | Tailwind CSS v4, Radix UI, komponen shadcn-style |
| Data & Validasi | TanStack Query, React Hook Form, Zod |
| Database & Auth | Supabase PostgreSQL (RLS & RPC), Supabase Auth, Supabase Storage |
| Pembayaran | SennPayy API v1, ShopeePay SNAP, SumoPod, transfer manual, Saldo Ebrystore |
| Media & Email | Sharp (optimasi WebP), Nodemailer (SMTP), Firebase Admin/FCM worker |
| Mobile | Capacitor 8 (Android & iOS) |
| Pengujian | Vitest (unit), Playwright (E2E), k6 (`tests/perf/`) |
| Build & CI | Vite 8, ESLint, Prettier, GitHub Actions |

## Menjalankan secara lokal

Prasyarat: Node.js 22 atau lebih baru, dan npm.

```sh
git clone https://github.com/ebryany/ebrystoree_app.git
cd ebrystoree_app
npm install
```

Salin `.env.example` menjadi `.env`, lalu isi variabel yang dibutuhkan:

```sh
cp .env.example .env
```

Ringkasan variabel utama (detail lengkap ada di `.env.example`):

- **Publik (`VITE_*`)**: `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` (aman untuk bundle klien).
- **Server-only wajib**: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, dan `SETTINGS_ENCRYPTION_KEY`. Jangan pernah mengekspos service role key ke browser atau Git.
- **Opsional**: `SITE_URL`, `JOBS_CRON_TOKEN`, `ADMIN_PORTAL_PASSCODE`/`ADMIN_PORTAL_SECRET`, fallback gateway pembayaran, dan kredensial worker push FCM.

Jalankan server pengembangan:

```sh
npm run dev
```

## Perintah yang tersedia

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Server pengembangan Vite + TanStack Start |
| `npm run typecheck` | Pemeriksaan tipe TypeScript (`tsc --noEmit`) |
| `npm run lint` | Pemeriksaan ESLint |
| `npm run test:unit` | Menjalankan seluruh unit test dengan Vitest |
| `npm run test:e2e` | Menjalankan pengujian end-to-end dengan Playwright |
| `npm run ci` | Menjalankan `typecheck`, `lint`, dan `test:unit` |
| `npm run build` | Build produksi (tambahkan `NITRO_PRESET=node-server` untuk deploy VPS Node) |
| `npm run build:push-worker` | Build bundle worker Firebase Push |
| `npm run verify` | Menjalankan `typecheck`, `lint`, `test:unit`, dan `build` sekaligus |

## Struktur proyek

```text
src/
├── routes/                  Rute file-based (publik, dashboard, seller, operator, admin, API)
├── lib/                     Server functions, utilitas server, dan unit test (__tests__/)
├── components/              Komponen UI bersama dan per domain (ebry, admin, home, teras, dll.)
├── integrations/            Klien Supabase, middleware autentikasi, dan tipe database
└── services/                Worker layanan terpisah (mis. firebase-push)
supabase/migrations/         Migrasi SQL, kebijakan RLS, trigger, dan fungsi RPC
scripts/                     Skrip build tambahan (push worker)
deploy/                      Template unit systemd dan contoh env layanan produksi
capacitor-shell/             Shell aplikasi mobile Capacitor
tests/                       Pengujian Playwright (e2e/) dan beban k6 (perf/)
docs/                        Dokumentasi arsitektur, system design, keamanan, dan audit
```

## Dokumentasi & Keamanan

- Indeks lengkap dokumentasi teknis tersedia di [docs/README.md](docs/README.md) dan acuan arsitektur terbaru di [docs/system-design/README.md](docs/system-design/README.md).
- Riwayat perubahan rilis dicatat di [CHANGELOG.md](CHANGELOG.md).
- Keamanan diterapkan berlapis: RLS aktif pada tabel pengguna/transaksi, isolasi data antar-toko, signed URL berumur pendek untuk file produk digital, verifikasi signature dan idempotensi webhook pembayaran, enkripsi kredensial pihak ketiga di server, serta proteksi field sensitif di database.

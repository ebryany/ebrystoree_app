# Standar Keamanan, Budget Performa Ringan, & Roadmap Pengembangan Mobile

---

## 1. Security by Design (Wajib Sejak Hari Pertama)

Mengadopsi seluruh kebijakan keamanan EBRYSTORE (`AGENTS.md`) untuk lingkungan perangkat mobile:

1. **Zero Secret di Bundle Mobile:**
   - Aplikasi mobile **hanya** menyimpan `PUBLIC_API_BASE_URL`, `PUBLIC_SUPABASE_URL`, dan `PUBLIC_SUPABASE_ANON_KEY` (publishable key).
   - **Dilarang keras** menaruh `SUPABASE_SERVICE_ROLE_KEY`, secret webhook/payment gateway, API key SMTP/WA, atau private key Firebase Admin di `apps/mobile`.
2. **Penyimpanan Sesi & Data Sensitif:**
   - Access token & refresh token Supabase Auth wajib disimpan di **Android Keystore / iOS Keychain** (`expo-secure-store`), bukan `AsyncStorage` teks polos.
   - Cache draft chat & data pribadi di MMKV wajib **diisolasi per `user.id`** dan dibersihkan penuh (`clearUserLocalStorage`) saat logout atau ganti akun.
3. **Mutual Zero-Trust di `apps/api` (Hono):**
   - Semua payload divalidasi dengan skema Zod `.strict()`.
   - Verifikasi kepemilikan resource (`order.user_id === userId`, `store.user_id === userId`, keanggotaan thread chat) dilakukan di server sebelum membaca/mengubah data.
   - Rate-limiting khusus untuk endpoint sensitif: login/OTP, checkout, request withdrawal, kirim pesan/lampiran chat, dan permintaan download file digital.
4. **Keamanan Media & Tautan Eksternal:**
   - Unduhan produk digital privat & lampiran chat memakai **signed URL berumur pendek** yang diverifikasi server (`deleted_at IS NULL`, hak akses aktif).
   - Unggahan gambar dari kamera/galeri menghapus metadata EXIF/GPS dan memverifikasi magic bytes di server.
   - Sebelum membuka tautan eksternal via `Linking.openURL` / `expo-web-browser`, wajib validasi skema (`https:` saja) lewat helper `safeExternalHref()` di `packages/shared`.
   - Seluruh `action_url` dari notifikasi FCM hanya diarahkan melalui whitelist peta deep-link internal (anti open-redirect).
5. **Pesan Error & Privasi Layar:**
   - Tidak pernah menampilkan error mentah PostgREST/SQL/HTTP ke toast/alert; seluruh error dipetakan lewat `toSafeUiErrorMessage()`.
   - Saldo pada kartu Seller Vault menyediakan tombol toggle sembunyikan saldo (persis web).

---

## 2. Budget Performa & Ukuran Aplikasi Ringan

Target terukur agar aplikasi nyaman dipakai di HP Android RAM 3-4 GB dan jaringan 4G tidak stabil:

| Metrik | Target Keras | Cara Mencapai |
| :--- | :---: | :--- |
| **Ukuran Unduhan Play Store (`.aab` split ABI)** | **< 25 MB** (Expo) / **< 14 MB** (Kotlin) | Tanpa library 3D/chart/UI kit gemuk; kompresi aset WebP; aktifkan R8/ProGuard + shrinkResources di Android; subset font lokal (`Sora`, `Manrope`, `JetBrains Mono`). |
| **Cold Start Time (HP kelas menengah)** | **< 1,8 detik** | Engine Hermes aktif (bytecode precompiled), bootstrap paralel 1 endpoint `/v1/me/bootstrap`, lazy-load layar Seller & modal. |
| **Frame Rate Scroll (Katalog, Teras, Chat)** | **>= 58-60 fps** | Pakai `@shopify/flash-list` dengan `estimatedItemSize` akurat, memo item list, `expo-image` dengan disk cache & ukuran thumbnail sesuai grid. |
| **Konsumsi RAM rata-rata** | **< 180 MB** | Batasi window pesan chat 50 item + load more, batasi cache memori gambar, bersihkan channel Supabase Realtime saat berpindah latar/logout. |
| **Payload API per halaman list** | **< 25 KB (gzip)** | DTO ramping tanpa kolom deskripsi panjang/HTML di endpoint daftar, wajib paginasi cursor. |
| **Konsumsi RAM Backend API (`apps/api`)** | **< 65 MB per worker** | Hono + Node.js 22 tipis tanpa ORM berat, koneksi pooled ke Supabase. |

---

## 3. Roadmap Pengembangan Bertahap

### Fase 0 - Fondasi Monorepo & Design Tokens (1 Minggu)
- Inisialisasi workspace `pnpm` di `mobile-app/` (`apps/api`, `apps/mobile`, `packages/shared`).
- Implementasi `packages/shared`: skema Zod dasar, `ORDER_STATUS_LABEL`, `PAYMENT_STATUS_LABEL`, `statusTone`, `formatIDR`, `safeExternalHref`, dan `toSafeUiErrorMessage`.
- Implementasi `apps/mobile/src/theme/`: seluruh token warna Light/Dark + Teras + Chat dari `01-WEB-TO-MOBILE-DESIGN-SYSTEM.md`, bundle font lokal (`Sora`, `Manrope`, `JetBrains Mono`), dan komponen primitif (`Button`, `SurfaceCard`, `StatusPill`, `EmptyState`, `ErrorState`, `Skeleton`).
- Implementasi `apps/api`: kerangka Hono, middleware verifikasi JWT Supabase (fail-closed), rate limiter, dan `/health` + `/v1/me/bootstrap`.

### Fase 1 - MVP Pembeli: Auth, Katalog, Checkout, & Pesanan (2-3 Minggu)
- Login/daftar/sesi aman via Supabase Auth + `expo-secure-store`.
- Layar **Jelajah** (katalog 2 kolom, pencarian omni, detail produk/jasa/toko).
- **QuickCheckoutSheet** (QRIS + saldo MyPay, idempotency key, `maxQty = 1` untuk kode/unik) & **TopUpSheet**.
- Layar **Pesanan & Produk Saya**: timeline status, struk digital, konfirmasi terima (melepas rekber), unduh berkas privat via signed URL, dan salin kode stok.

### Fase 2 - Chat Modern Realtime & Push Notification (1-2 Minggu)
- Inbox & ruang chat modern (`.buyer-chat` palette, 100% seragam dengan web `/dashboard/chat` & `/seller/chat`).
- Integrasi Supabase Realtime (pesan baru, typing/recording broadcast, centang baca) + antrean offline MMKV.
- Integrasi `@react-native-firebase/messaging` ke `ebrystore-push-worker.service` + deep-link notifikasi ke seluruh layar.

### Fase 3 - Dashboard Seller Penuh (2 Minggu)
- Shell 5-tab Seller + Kartu Vault **Saldo siap tarik** + 3 metrik + antrean kerja + mini grafik tren.
- Kelola pesanan produk & jasa seller, kelola produk/jasa, restock kode (`seller_ingest_stock_codes`), Chat Pelanggan (termasuk `/` quick reply & kartu katalog), dan **Tarik Saldo** (fail-closed `request_withdrawal`).

### Fase 4 - Teras Sosial-Commerce, Hardening QA, & Rilis Store (2 Minggu)
- Feed **Teras** monokrom (utas, balasan inline, like/reaksi/bookmark optimistik, Teras Notes 24 jam, kartu produk tertaut).
- Audit QA & Keamanan menyeluruh: uji regresi lintas akun (IDOR/BOLA), uji jaringan offline/lambat, uji ukuran `.aab` & profil memori di HP Android nyata (360px & 390px, Light & Dark), lalu rilis Internal Testing Google Play (dan TestFlight jika iOS).

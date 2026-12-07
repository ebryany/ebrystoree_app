# Arsitektur & Tech Stack Ringan Aplikasi Mobile EBRYSTORE (Dari 0)

Dokumen ini menetapkan rancangan arsitektur **dari 0** untuk aplikasi mobile EBRYSTORE dan **Backend API baru yang independen** (tidak memakai `/api/mobile/v1/*` milik web), namun berbagi **satu database Supabase produksi yang sama** (`wcxaheqnnsbhifpgiedk`).

---

## 1. Gambaran Besar Arsitektur

```mermaid
flowchart LR
  subgraph Mobile["Aplikasi Mobile (apps/mobile)"]
    UI["UI Native (Expo RN + Hermes)\nDesign Tokens Ebrystore"]
    TQ["TanStack Query + MMKV"]
    SBClient["Supabase Client\n(Auth JWT + Realtime saja)"]
    FCM["Firebase Messaging\n(FCM Token & Deep-Link)"]
  end

  subgraph API["Backend API Baru (apps/api)"]
    Hono["Hono + Zod + TypeScript\n(api.ebrystore.my.id)"]
    AuthMW["JWT Verifier + RBAC + Rate Limit"]
    Biz["Commerce, Rekber, Seller, Chat,\nMedia Signed URL, Webhooks"]
  end

  subgraph SharedInfra["Infrastruktur Produksi Bersama"]
    SupaDB["Supabase PostgreSQL\n(Tabel + RLS + RPC Terverifikasi)"]
    SupaStore["Supabase Storage\n(Bucket Privat & Publik)"]
    PushW["ebrystore-push-worker.service\n(FCM Push Dispatcher)"]
    PG["Payment Gateways\n(QRIS / DigitalPedia / SennPayy / ShopeePay)"]
  end

  UI --> TQ
  TQ -->|"HTTPS JSON + Bearer JWT"| Hono
  Hono --> AuthMW --> Biz
  Biz -->|"Service Role / RPC"| SupaDB
  Biz -->|"Signed URL / Upload"| SupaStore
  Biz --> PG
  UI --> SBClient
  SBClient -->|"Auth & Realtime WS (RLS)"| SupaDB
  SupaDB -->|"Realtime/Queue"| PushW --> FCM
```

### Mengapa Memisahkan Backend API Baru (`apps/api`)?
1. **Payload khusus mobile (super ramping):** endpoint web/SSR sering mengirim objek lengkap untuk kebutuhan halaman desktop. API khusus mobile hanya mengirim DTO ringkas + paginasi cursor sehingga hemat kuota dan parsing JSON di HP cepat.
2. **Bebas dari siklus deploy SSR web:** perbaikan atau penambahan endpoint mobile tidak perlu rebuild Nitro SSR web, dan sebaliknya.
3. **Zero-Trust Security:** kunci sensitif (`SUPABASE_SERVICE_ROLE_KEY`, secret payment gateway, kunci enkripsi, aturan moderasi) 100% tinggal di server API, tidak pernah masuk ke bundle APK/IPA.
4. **Satu sumber kebenaran data:** web dan mobile membaca & menulis ke tabel serta RPC Supabase yang sama sehingga saldo, stok, pesanan, rekber, chat, dan notifikasi selalu sinkron real-time.

---

## 2. Rekomendasi Tech Stack Ringan (Utama)

### 2.1 Backend API (`apps/api`)

| Lapisan | Pilihan Paket | Alasan Ringan & Praktis |
| :--- | :--- | :--- |
| **Framework HTTP** | **Hono** (`hono`) | Inti hanya ~14 KB, nol dependensi berat, routing ultra cepat, konsumsi RAM ~30-60 MB per proses. |
| **Runtime** | **Node.js 22 LTS** (`@hono/node-server`) atau **Bun** | Node.js 22 sudah tersedia dan stabil di VPS produksi `43.156.83.235` dengan systemd yang seragam dengan web. |
| **Validasi & Kontrak** | **Zod** (`@hono/zod-validator`) + **Hono RPC (`hc`)** | Validasi skema ketat `.strict()` sekaligus menghasilkan tipe klien otomatis untuk mobile tanpa codegen berat. |
| **Akses Database** | **`@supabase/supabase-js`** (server client) + opsional **`postgres`** | Memanggil RPC transaksi & rekber produksi yang sudah ada (`request_withdrawal`, `get_store_balance`, `mark_inquiry_read`, dll.) dan Storage Signed URL. |
| **Observabilitas & Keamanan** | Structured JSON logging (`pino` ringan atau logger native), rate limiter memori/Redis, header keamanan, verifikasi JWT via JWKS/`auth.getUser`. | Jejak audit jelas tanpa overhead APM berat. |

**Target Hosting API:** jalankan sebagai service systemd terpisah (mis. `ebrystore-api.service` di port `127.0.0.1:3100`, reverse proxy Nginx/Cloudflare ke `https://api.ebrystore.my.id`) di VPS Singapura `43.156.83.235` agar latensi ke user Indonesia dan ke database Supabase minimal.

### 2.2 Aplikasi Mobile (`apps/mobile`) - Opsi Utama (Android + iOS)

| Lapisan | Pilihan Paket | Alasan Ringan & Praktis |
| :--- | :--- | :--- |
| **Framework** | **Expo SDK (New Architecture + Hermes)** + **TypeScript** | Satu bahasa dengan web & API (`packages/shared` langsung terpakai), engine Hermes membuat startup cepat dan hemat memori. |
| **Navigasi** | **Expo Router** | File-based routing (dekat dengan pola TanStack Router di web) dan deep-linking otomatis untuk notifikasi FCM. |
| **Server State & Fetch** | **TanStack Query v5** + **Hono RPC Client (`hc`)** | Pola cache, invalidasi, dan optimistic update identik dengan web. |
| **Local State & Storage** | **Zustand** (~1 KB) + **react-native-mmkv** + **expo-secure-store** | MMKV berbasis C++ (~30x lebih cepat dari AsyncStorage) untuk cache & draft; `expo-secure-store` khusus menyimpan session token di Android Keystore / iOS Keychain. |
| **List & Media** | **@shopify/flash-list** + **expo-image** | Kunci 60fps di HP Android RAM 3-4 GB (recycle view native + cache gambar WebP agresif). |
| **Styling & Ikon** | **StyleSheet + Token Ebrystore** (atau **NativeWind v4**) + **lucide-react-native** | Hindari UI kit berat (NativeBase/Tamagui/RN Paper) agar bundle ramping dan 100% patuh token `01-WEB-TO-MOBILE-DESIGN-SYSTEM.md`. |
| **Bottom Sheet & Gesture** | **react-native-gesture-handler** + **react-native-reanimated** + **@gorhom/bottom-sheet** | Animasi dijalankan di UI thread (60fps) untuk Quick Checkout, Top-Up, dan swipe-to-reply Chat. |
| **Auth, Realtime, & Push** | **@supabase/supabase-js** (khusus Auth + Realtime) + **@react-native-firebase/messaging** | Langsung tersambung ke Supabase Auth/Realtime dan `ebrystore-push-worker.service` tanpa membuat broker push baru. |
| **Font Lokal** | **expo-font** (`Sora`, `Manrope`, `JetBrains Mono` subset lokal) | Bebas ketergantungan jaringan saat render pertama. |

**Estimasi Ukuran Rilis:** ~18-25 MB (Android App Bundle `.aab` split ABI via Google Play).

---

## 3. Alternatif Khusus Android-Only (Paling Irit RAM & APK Terkecil)

Jika target tahap awal **100% hanya Android** dan prioritas utama adalah ukuran aplikasi <15 MB serta konsumsi RAM serendah mungkin di HP spesifikasi rendah:

| Lapisan | Pilihan Paket Android Native |
| :--- | :--- |
| **Bahasa & UI** | **Kotlin** + **Jetpack Compose** (Material 3 di-override dengan token Hex Ebrystore) + Navigation Compose |
| **Networking & JSON** | **Ktor Client** (engine OkHttp) + **Kotlinx Serialization** |
| **Cache & Secure Storage** | **Room** (SQLite lokal untuk katalog & riwayat chat) + **DataStore** + Android Keystore |
| **Media & Push** | **Coil 3** (WebP/cache ringan) + **Firebase Cloud Messaging** |
| **Realtime & Auth** | **supabase-kt** (Auth + Realtime saja), seluruh transaksi tetap ke **Hono API** |

*Trade-off jujur:* ukuran AAB hanya ~8-14 MB dan startup paling cepat, tetapi tidak bisa berbagi kode TypeScript/Zod (`packages/shared`) dengan `apps/api` dan butuh kode terpisah bila nanti merilis iOS.

---

## 4. Pembagian Jalur Komunikasi (API vs Supabase Langsung)

| Aktivitas | Jalur Resmi | Alasan |
| :--- | :--- | :--- |
| Sign in / Sign up / Refresh JWT / Logout | **Supabase Auth** | Token JWT kompatibel 100% dengan RLS dan Backend API. |
| Langganan pesan chat masuk, status mengetik, badge realtime | **Supabase Realtime** | WebSocket sudah aktif di publikasi DB (`product_inquiries`, `product_inquiry_messages`, `digital_order_receipts`, `notifications`) dan dilindungi RLS. |
| Katalog beranda, pencarian produk/jasa, detail toko | **Hono API** (dengan cache pendek & DTO ramping) | Mencegah over-fetching kolom internal dan menyederhanakan agregasi harga/rating. |
| Keranjang checkout, buat pesanan, QRIS/pembayaran manual, pembatalan | **Hono API** | Validasi harga/stok di server, idempotency key, pembatalan QR lama, post-settlement hook. |
| Rekber, konfirmasi terima digital, unduh berkas privat, refund | **Hono API** | Verifikasi kepemilikan ketat, magic-byte/signed URL TTL pendek, proteksi escrow. |
| Dashboard Seller, manajemen produk/jasa, stok kode, penarikan saldo | **Hono API** | Validasi status toko aktif, fail-closed `request_withdrawal`, pemisahan produk reseller. |
| Kirim pesan chat, lampiran gambar/dokumen/VN, tandai dibaca | **Hono API** | Sanitasi lampiran, validasi MIME/ukuran, deduplikasi notifikasi & trigger FCM push. |
| Registrasi token FCM perangkat | **Hono API** | Menyimpan token terikat ke `auth.uid()` dengan rotasi & pembersihan saat logout. |

---

## 5. Paket yang Sengaja Dilarang Masuk ke Mobile

Untuk menjaga aplikasi tetap ringan, **jangan** membawa dependensi web berikut ke `apps/mobile`:
- `three`, `@react-three/fiber`, `@shadergradient/react` (3D/WebGL berat)
- `recharts` (gunakan grafik SVG ringan custom / `react-native-svg` tipis hanya untuk 1 mini sparkline Seller)
- `lenis`, `framer-motion` / `motion` web, Radix DOM primitives
- `nodemailer`, `sharp`, SDK server atau secret apa pun

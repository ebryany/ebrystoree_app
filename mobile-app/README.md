# EBRYSTORE Mobile App (Built From Scratch)

Workspace khusus untuk pengembangan **aplikasi mobile EBRYSTORE dari 0** beserta **Backend API ringan tersendiri**, menggunakan **database Supabase produksi yang sama** (`wcxaheqnnsbhifpgiedk`) tanpa bergantung pada endpoint lama `/api/mobile/v1/*` milik aplikasi web.

## Prinsip Utama

1. **Paritas Visual dari Web:** seluruh warna, tipografi, ritme spasi, radius, komponen status, mode gelap/terang, serta 3 register visual (Marketplace/Seller, Teras Sosial Monokrom, dan Chat Modern) diterjemahkan langsung dari `DESIGN.md` dan `src/styles.css` versi web.
2. **Ringan Sejak Hari Pertama:** backend menggunakan **Hono + Zod + TypeScript** (~14 KB core, 30-60 MB RAM), klien mobile menggunakan **Expo (React Native New Architecture + Hermes)** dengan **FlashList + expo-image + MMKV + TanStack Query** (atau opsi Android-only **Kotlin + Jetpack Compose**).
3. **Database Bersama, Zero-Trust API:** autentikasi sesi dan langganan Realtime (chat & notifikasi) langsung ke **Supabase Auth/Realtime** yang dilindungi RLS; seluruh transaksi, QRIS, rekber/escrow, pencairan saldo, file digital privat, dan moderasi wajib melewati **Backend API Hono** (`apps/api`).
4. **Menjaga Baseline Web & Produksi:** folder ini terisolasi dari build web (`tsconfig.json` web hanya memindai `src/`), dan kontrak backend wajib menjaga seluruh invariant **Protected Hardened E2E Baseline (`105aece`)** di Supabase.

## Indeks Laporan & Blueprint (`docs/`)

| Dokumen | Isi Utama |
| :--- | :--- |
| [01-WEB-TO-MOBILE-DESIGN-SYSTEM.md](docs/01-WEB-TO-MOBILE-DESIGN-SYSTEM.md) | Bedah lengkap Design System web ke mobile: 3 register visual, tabel lengkap token OKLCH ke Hex (Light & Dark) + rasio kontras WCAG AA terverifikasi, tipografi (`Sora`, `Manrope`, `JetBrains Mono`), radius/spacing/elevation/motion, komponen inti, dan hard gate anti-slop. |
| [02-ARCHITECTURE-AND-TECH-STACK.md](docs/02-ARCHITECTURE-AND-TECH-STACK.md) | Rekomendasi tech stack ringan dari 0 (`Hono` API + `Expo React Native` / opsi `Kotlin Compose`), perbandingan beban RAM/APK, pembagian jalur API vs Supabase, dan struktur monorepo. |
| [03-API-AND-SUPABASE-CONTRACT.md](docs/03-API-AND-SUPABASE-CONTRACT.md) | Pemetaan modul endpoint Backend API baru terhadap tabel, RLS, Realtime, Storage, dan RPC Supabase produksi serta daftar invariant Rekber, Chat, dan Notifikasi yang dilarang dilanggar. |
| [04-SCREEN-MAP-AND-NAVIGATION.md](docs/04-SCREEN-MAP-AND-NAVIGATION.md) | Peta layar lengkap Buyer (5-tab dock + Katalog, Checkout, Pesanan, Struk Digital, Chat, Teras) dan Seller (5-tab dock + Vault, Antrean, Katalog, Chat, Keuangan), deep-link FCM, dan aturan layar 360-430px. |
| [05-SECURITY-PERFORMANCE-AND-ROADMAP.md](docs/05-SECURITY-PERFORMANCE-AND-ROADMAP.md) | Standar Security by Design mobile (Keystore/Keychain, zero `service_role`, validasi URL & signed media), budget performa ringan (<25 MB AAB, 60fps), dan rencana kerja bertahap Fase 0 sampai Rilis Store. |

## Struktur Folder Aplikasi

```text
mobile-app/
├── README.md
├── docs/                                # Laporan design system & blueprint teknis mobile
├── apps/
│   ├── api/                             # Backend API ringan (Hono + Zod + TypeScript)
│   │   └── src/
│   │       ├── routes/                  # Endpoint REST/RPC per domain
│   │       ├── middleware/              # Verifikasi JWT Supabase, rate-limit, RBAC
│   │       ├── services/                # Gateway QRIS, media signed URL, push trigger
│   │       └── lib/                     # Client Supabase server, logger, error mapper
│   └── mobile/                          # Aplikasi Mobile dari 0 (Expo / React Native)
│       └── src/
│           ├── app/                     # Layar berbasis Expo Router (Buyer, Seller, Auth, Modal)
│           ├── theme/                   # Design tokens Light/Dark hasil konversi web
│           ├── components/              # Primitif UI (Button, Card, StatusPill, Sheet, ChatBubble)
│           ├── features/                # Modul fitur (catalog, checkout, orders, teras, chat, seller)
│           ├── services/                # Hono RPC client, Supabase Auth/Realtime, FCM bridge
│           └── store/                   # State lokal ringan (Zustand + MMKV)
└── packages/
    └── shared/                          # Kontrak bersama API <-> Mobile
        └── src/
            ├── schemas/                 # Validasi Zod ketat (.strict())
            ├── types/                   # DTO ramping khusus mobile
            └── utils/                   # Format IDR, label/tone status, sanitasi URL
```

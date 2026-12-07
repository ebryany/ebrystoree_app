# `apps/mobile` - Aplikasi Mobile EBRYSTORE (Dari 0)

Aplikasi mobile native ringan yang dibangun dari 0 (rekomendasi utama: **Expo React Native + Hermes + Expo Router + TypeScript**, dengan alternatif Android-only **Kotlin + Jetpack Compose**).

## Struktur Folder Aplikasi

- `src/app/` : pohon rute layar (Expo Router) untuk grup `(auth)`, `(buyer)`, `(seller)`, layar detail (`product`, `service`, `order`, `chat`, `thread`), dan `modals`.
- `src/theme/` : definisi token warna Light & Dark (termasuk override Teras monokrom dan Chat `.buyer-chat`), tipografi (`Sora`, `Manrope`, `JetBrains Mono`), spasi, radius, dan aturan motion dari [../../docs/01-WEB-TO-MOBILE-DESIGN-SYSTEM.md](../../docs/01-WEB-TO-MOBILE-DESIGN-SYSTEM.md).
- `src/components/` : komponen primitif ringan (`Button`, `SurfaceCard`, `StatusPill`, `ActionRequiredCard`, `OrderCard`, `EmptyState`, `ErrorState`, `Skeleton`, `BottomSheet`, `ChatBubble`).
- `src/features/` : modul fitur terpisah per domain (`catalog`, `checkout`, `orders`, `teras`, `chat`, `seller`, `notifications`, `wallet`).
- `src/services/` : klien Hono RPC (`apps/api`), klien Supabase khusus **Auth + Realtime**, bridge **Firebase Cloud Messaging (FCM)**, dan validator deep-link internal.
- `src/store/` : state lokal tipis (`Zustand`) dan adapter penyimpanan `MMKV` + `expo-secure-store` terisolasi per akun.

## Aturan Implementasi

- Selalu ikuti 3 register visual web (Marketplace/Seller, Teras Monokrom, Chat Modern) dan target sentuh minimum `44px`.
- Selalu gunakan `@shopify/flash-list` dan `expo-image` pada seluruh daftar panjang.
- Dilarang menaruh secret server atau `service_role` di dalam folder ini.

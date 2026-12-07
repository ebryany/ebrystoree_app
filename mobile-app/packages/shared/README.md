# `packages/shared` - Kontrak Bersama API & Mobile

Paket TypeScript murni tanpa dependensi DOM atau native yang dipakai bersama oleh `apps/api` dan `apps/mobile`.

## Struktur Folder

- `src/schemas/` : skema validasi **Zod** ketat (`.strict()`) untuk request/response checkout, chat, penarikan saldo, profil, dan filter pencarian.
- `src/types/` : definisi DTO ramping khusus mobile (Produk, Jasa, Pesanan, Struk Digital, Percakapan Chat, Ringkasan Seller Vault, Utas Teras, Notifikasi).
- `src/utils/` : utilitas murni bersama:
  - `formatIDR` (format mata uang Rupiah `id-ID`)
  - `statusTone` & label Bahasa Indonesia (`ORDER_STATUS_LABEL`, `PAYMENT_STATUS_LABEL`)
  - `safeExternalHref` & pemetaan whitelist deep-link internal notifikasi
  - `toSafeUiErrorMessage` (pemetaan kode error API ke pesan aman Bahasa Indonesia)
  - `detectOffPlatformRisk` & template `/` quick reply chat Seller

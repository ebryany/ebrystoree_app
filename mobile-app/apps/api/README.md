# `apps/api` - Backend API Ringan EBRYSTORE Mobile (Hono)

Layanan API independen yang dibangun dari 0 menggunakan **Hono + Zod + TypeScript** di atas **database Supabase produksi yang sama** (`wcxaheqnnsbhifpgiedk`).

## Tanggung Jawab Modul

- `src/routes/` : grup endpoint versi baru (`/v1/me`, `/v1/catalog`, `/v1/orders`, `/v1/service-orders`, `/v1/chats`, `/v1/teras`, `/v1/seller`, `/v1/notifications`, `/health`).
- `src/middleware/` : verifikasi JWT Supabase (`Authorization: Bearer <token>`, fail-closed), pemeriksaan peran/toko aktif, rate limiting, dan header keamanan.
- `src/services/` : integrasi RPC Supabase (rekber, withdrawal, digital receipt, chat read/edit/delete), signed URL Storage privat, sanitasi gambar, dan integrasi gateway pembayaran.
- `src/lib/` : inisialisasi Supabase server client, pemetaan error aman (`toSafeUiErrorMessage`), dan logger terstruktur bebas secret/PII.

## Rencana Target Runtime & Deploy

- Runtime: Node.js 22 (`@hono/node-server`) atau Bun.
- Target produksi VPS `43.156.83.235`: service systemd terpisah (mis. `ebrystore-api.service` pada `127.0.0.1:3100`, diekspos di `https://api.ebrystore.my.id`).
- Referensi kontrak endpoint dan invariant baseline: lihat [../../docs/03-API-AND-SUPABASE-CONTRACT.md](../../docs/03-API-AND-SUPABASE-CONTRACT.md).

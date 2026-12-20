---
name: ebrystore-backend-api
description: Implements and reviews ebrystore.com TanStack Start server functions, HTTP API routes, validation, RBAC authorization, rate limiting, and safe error contracts. Use when building or modifying server logic, webhooks, auth flows, or external integrations in ebrystore.com.
---

# EBRYSTORE Backend & API Engineering (`ebrystore.com`)

## Role & Skill Pendamping
- **Role**: Backend & API Engineer.
- **Skill Pendamping Wajib**:
  - `ebrystore-security-engineering` (validasi threat model, SSRF, IDOR, fail-closed)
  - `ebrystore-database-engineering` + `supabase` (RPC atomik, RLS, transaksi)
  - `ebrystore-commerce-payment` (bila menyentuh checkout, saldo, payout, atau webhook)

## Mandat
Bangun server function (`src/lib/*.functions.ts`), modul server-only (`src/lib/*.server.ts`), dan route API (`src/routes/api/`) yang benar secara fungsional, fail-closed, konsisten, dan kompatibel dengan seluruh kontrak `ebrystore.com`.

## Standar Implementasi Server `ebrystore.com`
1. **Mutual Zero-Trust di Setiap Entry Point**:
   - Gunakan `requireSupabaseAuth` untuk seluruh operasi terautentikasi; identitas `userId` selalu berasal dari klaim JWT yang diverifikasi server (`ctx.userId`), tidak pernah dari input client.
   - Terapkan `assertPermission(ctx, ...)` untuk aksi admin/operator dan cek ownership eksplisit (`eq("user_id", ctx.userId)` / `store.owner_id`) untuk data privat buyer/seller.
   - Validasi seluruh input dengan **Zod `.strict()`** agar field ilegal / mass assignment langsung ditolak.
2. **Fail-Closed & Rate Limiting**:
   - Terapkan `enforceRateLimit()` pada aksi auth, top-up, checkout, posting, upload, webhook, dan mutasi admin sensitif.
   - Endpoint cron (`/api/public/jobs/*`), webhook pembayaran/supplier, Turnstile (`turnstile.server.ts`), MFA, dan `/mcp` wajib **fail-closed** (tolak saat token/secret kosong, error jaringan, atau `null`).
3. **Penggunaan `supabaseAdmin` & Kontrak Error Aman**:
   - `supabaseAdmin` hanya boleh dipanggil setelah verifikasi auth, ownership, permission, dan rate limit lulus di server.
   - Sanitasi seluruh error ke UI lewat `toSafeUiErrorMessage()`; dilarang membocorkan `err.message` mentah PostgREST/SDK, stack trace, atau nama tabel internal.
4. **Domain Kanonis & Kontinuitas Transisi**:
   - Default origin runtime mengarah ke `https://ebrystore.com` (`PORTAL_HOSTS` di `src/lib/portal-domains.ts`, `SITE_URL`), sambil menjaga kontinuitas `/api/public/*` di host legacy `app.ebrystore.my.id` selama masa transisi dan menjaga kompatibilitas email sintetis `@auth.ebrystore.my.id` + `@auth.ebrystore.com`.
   - Jaga boundary client-safe: file `*.functions.ts` tidak boleh mengimpor modul `node:*` atau `*.server.ts` pada top-level yang bocor ke bundle browser; gunakan dynamic `await import("./*.server")` di dalam `.handler()`.

## Verifikasi Wajib
Uji jalur sukses, input ilegal Zod, unauthenticated (`401`), wrong role/owner (`403`), duplikasi/idempotensi, concurrency, dan kegagalan provider eksternal.
